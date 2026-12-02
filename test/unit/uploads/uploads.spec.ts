import { describe, expect, it, vi } from 'vitest';
import { BadGatewayException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { UploadsService, VIEW_SECONDS } from '../../../src/modules/uploads/uploads.service';
import { PhotoLinkQueryDto, PhotosController } from '../../../src/modules/uploads/photos.controller';
import { linkExpiry, photoLinkConfig, signature } from '../../../src/common/http/photo-links';
import { PhotoUploadDto, UploadsController } from '../../../src/modules/uploads/uploads.controller';
import type { FarmContext } from '../../../src/common/auth/principal';
import { check } from '../../helpers/validate';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';

function configured(bucket?: string) {
  vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co/');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  if (bucket) vi.stubEnv('SUPABASE_STORAGE_BUCKET', bucket);
  else delete process.env.SUPABASE_STORAGE_BUCKET;
}

function storageReplies(response: Partial<Response> | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('UploadsService', () => {
  it('asks Supabase for a signed upload URL and returns where to PUT and the public URL', async () => {
    configured();
    const fetchMock = storageReplies({
      ok: true,
      json: async () => ({ url: '/object/upload/sign/farm-photos/f1/x.jpg?token=t0k' }),
    });
    const out = await new UploadsService().createPhotoUpload('f1', 'image/jpeg');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(
      /^https:\/\/proj\.supabase\.co\/storage\/v1\/object\/upload\/sign\/farm-photos\/f1\/activities\/\d{4}-\d{2}\/[0-9a-f-]{36}\.jpg$/,
    );
    expect(init).toEqual(expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ apikey: 'service-key', Authorization: 'Bearer service-key' }),
    }));
    expect(out.uploadUrl).toBe('https://proj.supabase.co/storage/v1/object/upload/sign/farm-photos/f1/x.jpg?token=t0k');
    expect(out.method).toBe('PUT');
    expect(out.headers).toEqual({ 'Content-Type': 'image/jpeg', 'x-upsert': 'false' });
    expect(out.publicUrl).toBe(`https://proj.supabase.co/storage/v1/object/public/farm-photos/${out.path}`);
  });

  it('uses a custom bucket and the right file extension', async () => {
    configured('work-photos');
    storageReplies({ ok: true, json: async () => ({ url: '/object/upload/sign/x?token=1' }) });
    const out = await new UploadsService().createPhotoUpload('f1', 'image/webp');
    expect(out.path).toMatch(/\.webp$/);
    expect(out.publicUrl).toContain('/object/public/work-photos/');
  });

  it('503 when the server is not set up for photos', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(new UploadsService().createPhotoUpload('f1', 'image/png')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    await expect(new UploadsService().createPhotoUpload('f1', 'image/png')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('502 when storage is unreachable, refuses, or answers oddly', async () => {
    configured();
    storageReplies(new Error('ECONNRESET'));
    await expect(new UploadsService().createPhotoUpload('f1', 'image/heic')).rejects.toThrow('Could not reach photo storage');
    storageReplies({ ok: false });
    await expect(new UploadsService().createPhotoUpload('f1', 'image/heic')).rejects.toThrow('refused');
    storageReplies({ ok: true, json: async () => ({}) });
    await expect(new UploadsService().createPhotoUpload('f1', 'image/heic')).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('UploadsController', () => {
  it('only people who can add field entries get upload links', () => {
    expect(new Reflector().get(PERMISSIONS_KEY, UploadsController.prototype.photo)).toEqual(['field:write']);
  });

  it('signs uploads for the caller farm', async () => {
    const svc = { createPhotoUpload: vi.fn(async () => 'signed') };
    const ctl = new UploadsController(svc as unknown as UploadsService);
    expect(await ctl.photo({ farmId: 'f1' } as FarmContext, { contentType: 'image/png' })).toBe('signed');
    expect(svc.createPhotoUpload).toHaveBeenCalledWith('f1', 'image/png');
  });

  it('only accepts image types', async () => {
    expect((await check(PhotoUploadDto, { contentType: 'image/jpeg' })).errors).toHaveLength(0);
    expect((await check(PhotoUploadDto, { contentType: 'application/pdf' })).properties).toEqual(['contentType']);
  });
});

describe('UploadsService.viewUrl', () => {
  it('asks Supabase for a 10-minute link to a private photo', async () => {
    configured();
    const fetchMock = storageReplies({ ok: true, status: 200, json: async () => ({ signedURL: '/object/sign/farm-photos/f/x.jpg?token=t' }) });
    expect(await new UploadsService().viewUrl('f/x.jpg')).toBe('https://proj.supabase.co/storage/v1/object/sign/farm-photos/f/x.jpg?token=t');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://proj.supabase.co/storage/v1/object/sign/farm-photos/f/x.jpg');
    expect(JSON.parse(String(init.body))).toEqual({ expiresIn: VIEW_SECONDS });
    vi.unstubAllGlobals();
  });

  it('says why a link could not be made', async () => {
    const svc = new UploadsService();
    vi.stubEnv('SUPABASE_URL', '');
    await expect(svc.viewUrl('f/x.jpg')).rejects.toBeInstanceOf(ServiceUnavailableException);
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(svc.viewUrl('f/x.jpg')).rejects.toBeInstanceOf(ServiceUnavailableException);
    configured();
    storageReplies(new Error('offline'));
    await expect(svc.viewUrl('f/x.jpg')).rejects.toThrow('Could not reach photo storage');
    storageReplies({ ok: false, status: 404 });
    await expect(svc.viewUrl('f/x.jpg')).rejects.toBeInstanceOf(NotFoundException);
    storageReplies({ ok: false, status: 400 });
    await expect(svc.viewUrl('f/x.jpg')).rejects.toBeInstanceOf(NotFoundException);
    storageReplies({ ok: false, status: 500 });
    await expect(svc.viewUrl('f/x.jpg')).rejects.toThrow('refused the link');
    storageReplies({ ok: true, status: 200, json: async () => ({}) });
    await expect(svc.viewUrl('f/x.jpg')).rejects.toThrow('gave no link');
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe('PhotosController', () => {
  const FARM = '608fa00d-e003-40d7-88b4-ca95b0c24c22';
  const PATH = `${FARM}/activities/2026-12/a.jpg`;
  function setup() {
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('WORKER_JWT_SECRET', 'y'.repeat(40));
    const uploads = { viewUrl: vi.fn(async () => 'https://proj.supabase.co/storage/v1/object/sign/x?token=t') };
    return { uploads, ctl: new PhotosController(uploads as unknown as UploadsService), cfg: photoLinkConfig()! };
  }

  it('redirects a good link to a short storage link', async () => {
    const { ctl, uploads, cfg } = setup();
    const e = linkExpiry(Date.now());
    expect(await ctl.open({ p: PATH, e: String(e), s: signature(cfg, PATH, e) })).toEqual({
      url: 'https://proj.supabase.co/storage/v1/object/sign/x?token=t',
      statusCode: 302,
    });
    expect(uploads.viewUrl).toHaveBeenCalledWith(PATH);
    vi.unstubAllEnvs();
  });

  it('refuses forged, edited, expired or odd links with 404', async () => {
    const { ctl, uploads, cfg } = setup();
    const e = linkExpiry(Date.now());
    const s = signature(cfg, PATH, e);
    await expect(ctl.open({ p: `${FARM}/other.jpg`, e: String(e), s })).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctl.open({ p: PATH, e: String(e + 86400), s })).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctl.open({ p: '../x', e: String(e), s })).rejects.toBeInstanceOf(NotFoundException);
    const past = 1_000_000;
    await expect(ctl.open({ p: PATH, e: String(past), s: signature(cfg, PATH, past) })).rejects.toBeInstanceOf(NotFoundException);
    vi.stubEnv('WORKER_JWT_SECRET', '');
    await expect(ctl.open({ p: PATH, e: String(e), s })).rejects.toBeInstanceOf(NotFoundException);
    expect(uploads.viewUrl).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('checks the query', async () => {
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: '123', s: 'sig' })).errors).toHaveLength(0);
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: 'soon', s: 'sig' })).properties).toEqual(['e']);
  });
});
