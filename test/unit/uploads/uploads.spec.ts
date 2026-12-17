import { describe, expect, it, vi } from 'vitest';
import { BadGatewayException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { UploadsService, VIDEO_LIMIT_MESSAGE, VIEW_SECONDS, isPdfPath } from '../../../src/modules/uploads/uploads.service';
import { PhotoLinkQueryDto, PhotosController } from '../../../src/modules/uploads/photos.controller';
import { PhotoSizesService } from '../../../src/modules/uploads/photo-sizes.service';
import type { FastifyReply } from 'fastify';
import { linkExpiry, photoLinkConfig, signature } from '../../../src/common/http/photo-links';
import { PhotoUploadDto, UploadsController } from '../../../src/modules/uploads/uploads.controller';
import type { FarmContext } from '../../../src/common/auth/principal';
import { check } from '../../helpers/validate';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { DriveCopyService } from '../../../src/modules/uploads/drive-copy.service';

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

describe('UploadsService documents', () => {
  it('signs document uploads under the farm documents folder', async () => {
    configured();
    const fetchMock = storageReplies({ ok: true, status: 200, json: async () => ({ url: '/object/upload/sign/x?token=t' }) });
    const out = await new UploadsService().createDocumentUpload('f1', 'application/pdf');
    expect(out.path).toMatch(/^f1\/documents\/[0-9a-f-]+\.pdf$/);
    expect(out.headers['Content-Type']).toBe('application/pdf');
    expect(out.publicUrl).toBe(`https://proj.supabase.co/storage/v1/object/public/farm-photos/${out.path}`);
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toContain('/upload/sign/farm-photos/f1/documents/');
  });

  it('signs expense bills (PDF or photo) under the farm expenses folder', async () => {
    configured();
    const fetchMock = storageReplies({ ok: true, status: 200, json: async () => ({ url: '/object/upload/sign/x?token=t' }) });
    const out = await new UploadsService().createExpenseUpload('f1', 'application/pdf');
    expect(out.path).toMatch(/^f1\/expenses\/\d{4}-\d{2}\/[0-9a-f-]+\.pdf$/);
    expect(out.headers['Content-Type']).toBe('application/pdf');
    expect(String((fetchMock.mock.calls[0] as unknown as [string])[0])).toContain('/upload/sign/farm-photos/f1/expenses/');
    expect((await new UploadsService().createExpenseUpload('f1', 'image/png')).path).toMatch(/\.png$/);
    expect(isPdfPath('a/b.PDF')).toBe(true);
    expect(isPdfPath('a/b.jpg')).toBe(false);
  });

  it('stores a file the API made and answers its canonical address', async () => {
    configured();
    const fetchMock = storageReplies({ ok: true, status: 200 });
    const url = await new UploadsService().saveFile('f1/reports/harvest/2026-12/a.png', Buffer.from('png'), 'image/png');
    expect(url).toBe('https://proj.supabase.co/storage/v1/object/public/farm-photos/f1/reports/harvest/2026-12/a.png');
    const [to, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(to).toBe('https://proj.supabase.co/storage/v1/object/farm-photos/f1/reports/harvest/2026-12/a.png');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('image/png');
    storageReplies({ ok: false, status: 400 });
    await expect(new UploadsService().saveFile('p', Buffer.from(''), 'image/png')).rejects.toThrow('Photo storage refused the file');
    storageReplies(new Error('down'));
    await expect(new UploadsService().saveFile('p', Buffer.from(''), 'image/png')).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('deletes a stored file, best effort', async () => {
    configured('docs');
    const fetchMock = storageReplies({ ok: true, status: 200 });
    expect(await new UploadsService().removeFile('f1/documents/a.pdf')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://proj.supabase.co/storage/v1/object/docs');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(String(init.body))).toEqual({ prefixes: ['f1/documents/a.pdf'] });
    storageReplies({ ok: false, status: 500 });
    expect(await new UploadsService().removeFile('p')).toBe(false);
    storageReplies(new Error('down'));
    expect(await new UploadsService().removeFile('p')).toBe(false);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(await new UploadsService().removeFile('p')).toBe(false);
    configured();
    const plain = storageReplies({ ok: true, status: 200 });
    await new UploadsService().removeFile('p');
    expect((plain.mock.calls[0] as unknown as [string])[0]).toBe('https://proj.supabase.co/storage/v1/object/farm-photos');
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(await new UploadsService().removeFile('p')).toBe(false);
  });
});

describe('UploadsController', () => {
  it('only people who can add field entries get upload links', () => {
    expect(new Reflector().get(PERMISSIONS_KEY, UploadsController.prototype.photo)).toEqual(['field:write']);
  });

  it('signs uploads for the caller farm', async () => {
    const svc = { createPhotoUpload: vi.fn(async () => 'signed') };
    const ctl = new UploadsController(svc as unknown as UploadsService, {} as DriveCopyService);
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

function fakeReply() {
  const sent: { headers: Record<string, string>; body?: unknown; redirect?: [string, number] } = { headers: {} };
  const reply = {
    header: vi.fn((k: string, v: string) => ((sent.headers[k] = v), reply)),
    send: vi.fn((b: unknown) => ((sent.body = b), reply)),
    redirect: vi.fn((u: string, c: number) => ((sent.redirect = [u, c]), reply)),
  };
  return { reply: reply as unknown as FastifyReply, sent };
}

describe('UploadsService: videos', () => {
  function storage(listPages: { metadata?: { size?: number } | null }[][], signOk = true) {
    configured();
    let page = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/object/list/')) return { ok: true, json: async () => listPages[page++] ?? [] } as Response;
      return { ok: signOk, json: async () => ({ url: '/object/upload/sign/farm-photos/v?token=t' }) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it("signs a video under the farm's videos folder for this month while there is space", async () => {
    vi.stubEnv('VIDEO_MONTHLY_MB', '1');
    const fetchMock = storage([[{ metadata: { size: 1000 } }, { metadata: null }, { metadata: {} }, {}]]);
    const out = await new UploadsService().createPhotoUpload('f1', 'video/quicktime');
    expect(out.path).toMatch(/^f1\/videos\/\d{4}-\d{2}\/[0-9a-f-]{36}\.mov$/);
    expect(out.headers['Content-Type']).toBe('video/quicktime');
    const [listUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(listUrl).toBe('https://proj.supabase.co/storage/v1/object/list/farm-photos');
    expect(JSON.parse(String(init.body))).toEqual({ prefix: expect.stringMatching(/^f1\/videos\/\d{4}-\d{2}$/), limit: 1000, offset: 0 });
  });

  it('signs a voice note in the same folder and under the same cap; WebM audio as .weba', async () => {
    vi.stubEnv('VIDEO_MONTHLY_MB', '1');
    storage([[]]);
    const m4a = await new UploadsService().createPhotoUpload('f1', 'audio/mp4');
    expect(m4a.path).toMatch(/^f1\/videos\/\d{4}-\d{2}\/[0-9a-f-]{36}\.m4a$/);
    expect(m4a.headers['Content-Type']).toBe('audio/mp4');
    storage([[]]);
    expect((await new UploadsService().createPhotoUpload('f1', 'audio/webm')).path).toMatch(/\.weba$/);
    vi.stubEnv('VIDEO_MONTHLY_MB', '0');
    storage([[]]);
    await expect(new UploadsService().createPhotoUpload('f1', 'audio/aac')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("403 VIDEO_LIMIT once this month's videos fill the space (pages through the list); photos still go", async () => {
    vi.stubEnv('VIDEO_MONTHLY_MB', '1');
    const full = Array.from({ length: 1000 }, () => ({ metadata: { size: 1000 } }));
    const fetchMock = storage([full, [{ metadata: { size: 48_576 } }]]);
    const err = await new UploadsService().createPhotoUpload('f1', 'video/mp4').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect((err as ForbiddenException).getResponse()).toEqual(expect.objectContaining({ code: 'VIDEO_LIMIT', message: VIDEO_LIMIT_MESSAGE }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.stubEnv('VIDEO_MONTHLY_MB', '0');
    storage([[]]);
    await expect(new UploadsService().createPhotoUpload('f1', 'video/webm')).rejects.toBeInstanceOf(ForbiddenException);
    const photo = storage([]);
    await new UploadsService().createPhotoUpload('f1', 'image/jpeg');
    expect(photo).toHaveBeenCalledTimes(1);
  });

  it('502 when the video list fails; 503 without storage', async () => {
    configured();
    storageReplies(new Error('down'));
    await expect(new UploadsService().folderBytes('f1/videos/2026-12')).rejects.toThrow('Could not reach photo storage');
    storageReplies({ ok: false });
    await expect(new UploadsService().folderBytes('f1/videos/2026-12')).rejects.toBeInstanceOf(BadGatewayException);
    delete process.env.SUPABASE_URL;
    await expect(new UploadsService().folderBytes('f1/videos/2026-12')).rejects.toBeInstanceOf(ServiceUnavailableException);
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await expect(new UploadsService().folderBytes('f1/videos/2026-12')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('takes video types for uploads and Drive originals', async () => {
    expect((await check(PhotoUploadDto, { contentType: 'video/mp4' })).errors).toHaveLength(0);
    expect((await check(PhotoUploadDto, { contentType: 'video/avi' })).properties).toEqual(['contentType']);
    expect((await check(PhotoUploadDto, { contentType: 'audio/x-m4a' })).errors).toHaveLength(0);
    expect((await check(PhotoUploadDto, { contentType: 'audio/wav' })).properties).toEqual(['contentType']);
  });
});

describe('PhotosController', () => {
  const FARM = '608fa00d-e003-40d7-88b4-ca95b0c24c22';
  const PATH = `${FARM}/activities/2026-12/a.jpg`;
  function setup(small: Buffer | null = null) {
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('WORKER_JWT_SECRET', 'y'.repeat(40));
    const uploads = { viewUrl: vi.fn(async () => 'https://proj.supabase.co/storage/v1/object/sign/x?token=t') };
    const sizes = { sized: vi.fn(async () => small) };
    return {
      uploads,
      sizes,
      ctl: new PhotosController(uploads as unknown as UploadsService, sizes as unknown as PhotoSizesService),
      cfg: photoLinkConfig()!,
    };
  }

  it('redirects a good link to a short storage link', async () => {
    const { ctl, uploads, sizes, cfg } = setup();
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    await ctl.open({ p: PATH, e: String(e), s: signature(cfg, PATH, e) }, reply);
    expect(sent.redirect).toEqual(['https://proj.supabase.co/storage/v1/object/sign/x?token=t', 302]);
    expect(sent.headers['Cache-Control']).toBe('private, max-age=300');
    expect(uploads.viewUrl).toHaveBeenCalledWith(PATH);
    expect(sizes.sized).not.toHaveBeenCalled();
  });

  it('sends a small copy itself, kept by the phone until the link expires', async () => {
    const img = Buffer.from('jpeg');
    const { ctl, uploads, sizes, cfg } = setup(img);
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    const now = (e - 1000) * 1000;
    await ctl.open({ p: PATH, e: String(e), s: signature(cfg, PATH, e), w: '400' }, reply, now);
    expect(sizes.sized).toHaveBeenCalledWith(PATH, '400');
    expect(sent.body).toBe(img);
    expect(sent.headers).toEqual({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=1000, s-maxage=1000, immutable' });
    expect(uploads.viewUrl).not.toHaveBeenCalled();
  });

  it('sends the full-screen copy as WebP', async () => {
    const { ctl, sizes, cfg } = setup(Buffer.from('webp'));
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    await ctl.open({ p: PATH, e: String(e), s: signature(cfg, PATH, e), w: '1280' }, reply);
    expect(sizes.sized).toHaveBeenCalledWith(PATH, '1280');
    expect(sent.headers['Content-Type']).toBe('image/webp');
  });

  it('opens a PDF by redirect, and never shrinks one (404 for a tile, no download)', async () => {
    const { ctl, uploads, sizes, cfg } = setup(Buffer.from('x'));
    const PDF = `${FARM}/expenses/2026-12/a.pdf`;
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    await expect(ctl.open({ p: PDF, e: String(e), s: signature(cfg, PDF, e), w: '400' }, reply)).rejects.toBeInstanceOf(NotFoundException);
    expect(sizes.sized).not.toHaveBeenCalled();
    await ctl.open({ p: PDF, e: String(e), s: signature(cfg, PDF, e) }, reply);
    expect(sent.redirect?.[1]).toBe(302);
    expect(uploads.viewUrl).toHaveBeenCalledWith(PDF);
  });

  it('plays a video by redirect, and never shrinks one (404 for a tile, no download)', async () => {
    const { ctl, uploads, sizes, cfg } = setup(Buffer.from('x'));
    const VIDEO = `${FARM}/videos/2026-12/v.mp4`;
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    await expect(ctl.open({ p: VIDEO, e: String(e), s: signature(cfg, VIDEO, e), w: '400' }, reply)).rejects.toBeInstanceOf(NotFoundException);
    expect(sizes.sized).not.toHaveBeenCalled();
    await ctl.open({ p: VIDEO, e: String(e), s: signature(cfg, VIDEO, e) }, reply);
    expect(sent.redirect?.[1]).toBe(302);
    expect(uploads.viewUrl).toHaveBeenCalledWith(VIDEO);
  });

  it('falls back to the original when a photo cannot be shrunk', async () => {
    const { ctl, uploads, cfg } = setup(null);
    const e = linkExpiry(Date.now());
    const { reply, sent } = fakeReply();
    await ctl.open({ p: PATH, e: String(e), s: signature(cfg, PATH, e), w: '1600' }, reply);
    expect(sent.redirect?.[1]).toBe(302);
    expect(uploads.viewUrl).toHaveBeenCalledWith(PATH);
  });

  it('refuses forged, edited, expired or odd links with 404', async () => {
    const { ctl, uploads, sizes, cfg } = setup(Buffer.from('x'));
    const { reply } = fakeReply();
    const e = linkExpiry(Date.now());
    const s = signature(cfg, PATH, e);
    await expect(ctl.open({ p: `${FARM}/other.jpg`, e: String(e), s, w: '400' }, reply)).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctl.open({ p: PATH, e: String(e + 86400), s }, reply)).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctl.open({ p: '../x', e: String(e), s }, reply)).rejects.toBeInstanceOf(NotFoundException);
    await expect(ctl.open({ p: `sizes/400/${PATH}`, e: String(e), s: signature(cfg, `sizes/400/${PATH}`, e) }, reply)).rejects.toBeInstanceOf(NotFoundException);
    const past = 1_000_000;
    await expect(ctl.open({ p: PATH, e: String(past), s: signature(cfg, PATH, past) }, reply)).rejects.toBeInstanceOf(NotFoundException);
    vi.stubEnv('WORKER_JWT_SECRET', '');
    await expect(ctl.open({ p: PATH, e: String(e), s }, reply)).rejects.toBeInstanceOf(NotFoundException);
    expect(uploads.viewUrl).not.toHaveBeenCalled();
    expect(sizes.sized).not.toHaveBeenCalled();
  });

  it('checks the query', async () => {
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: '123', s: 'sig' })).errors).toHaveLength(0);
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: '123', s: 'sig', w: '400' })).errors).toHaveLength(0);
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: 'soon', s: 'sig' })).properties).toEqual(['e']);
    expect((await check(PhotoLinkQueryDto, { p: 'a', e: '123', s: 'sig', w: '5000' })).properties).toEqual(['w']);
  });
});
