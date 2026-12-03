import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import sharp from 'sharp';

const later = vi.hoisted(() => ({ jobs: [] as Promise<unknown>[] }));
vi.mock('../../../src/modules/notifications/background', () => ({
  runLater: (work: () => Promise<unknown>) => later.jobs.push(work().catch((e: unknown) => e)),
}));

import { PhotoSizesService, shrinkWithSharp } from '../../../src/modules/uploads/photo-sizes.service';

const PATH = '608fa00d-e003-40d7-88b4-ca95b0c24c22/a b.jpg';
const STORE = 'https://proj.supabase.co/storage/v1/object/authenticated/farm-photos';
const UPLOAD = 'https://proj.supabase.co/storage/v1/object/farm-photos';

function configured() {
  vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co/');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
  delete process.env.SUPABASE_STORAGE_BUCKET;
}

/** Storage that answers by address: a Buffer (200), a number (that status) or an Error (no signal). */
function storage(files: Record<string, Buffer | number | Error>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return { ok: files.save !== 500, status: (files.save as number) ?? 200 } as Response;
    const f = files[url] ?? 404;
    if (f instanceof Error) throw f;
    if (typeof f === 'number') return { ok: false, status: f } as Response;
    return { ok: true, status: 200, arrayBuffer: async () => f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  later.jobs.length = 0;
});

describe('PhotoSizesService', () => {
  it('sends the kept small copy when there is one', async () => {
    configured();
    const fetchMock = storage({ [`${STORE}/sizes/400/${encodeURI(PATH)}`]: Buffer.from('small') });
    const svc = new PhotoSizesService();
    svc.shrink = vi.fn();
    expect((await svc.sized(PATH, '400'))?.toString()).toBe('small');
    expect(svc.shrink).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][1]).toEqual({ headers: { apikey: 'service-key', Authorization: 'Bearer service-key' } });
  });

  it('shrinks the original the first time and keeps the copy in storage', async () => {
    configured();
    const fetchMock = storage({ [`${STORE}/${encodeURI(PATH)}`]: Buffer.from('big') });
    const svc = new PhotoSizesService();
    svc.shrink = vi.fn(async () => Buffer.from('made'));
    expect((await svc.sized(PATH, '1600'))?.toString()).toBe('made');
    expect(svc.shrink).toHaveBeenCalledWith(Buffer.from('big'), 1600);
    await Promise.all(later.jobs);
    const save = fetchMock.mock.calls.find((c) => c[1]?.method === 'POST')!;
    expect(save[0]).toBe(`${UPLOAD}/sizes/1600/${encodeURI(PATH)}`);
    expect((save[1]!.headers as Record<string, string>)['x-upsert']).toBe('true');
  });

  it('reports a failed save without failing the answer', async () => {
    configured();
    storage({ [`${STORE}/${encodeURI(PATH)}`]: Buffer.from('big'), save: 500 });
    const svc = new PhotoSizesService();
    svc.shrink = vi.fn(async () => Buffer.from('made'));
    expect((await svc.sized(PATH, '400'))?.toString()).toBe('made');
    expect(String(await later.jobs[0])).toContain('Saving a small photo failed (500)');
  });

  it('gives null when the photo cannot be shrunk, so the original is sent', async () => {
    configured();
    storage({ [`${STORE}/${encodeURI(PATH)}`]: Buffer.from('heic') });
    const svc = new PhotoSizesService();
    svc.shrink = vi.fn(async () => {
      throw new Error('unsupported');
    });
    expect(await svc.sized(PATH, '400')).toBeNull();
    expect(later.jobs).toHaveLength(0);
  });

  it('is 404 for a missing photo and treats no signal as missing', async () => {
    configured();
    storage({ [`${STORE}/sizes/400/${encodeURI(PATH)}`]: new Error('offline') });
    await expect(new PhotoSizesService().sized(PATH, '400')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('needs storage set up', async () => {
    vi.stubEnv('SUPABASE_URL', undefined);
    await expect(new PhotoSizesService().sized(PATH, '400')).rejects.toBeInstanceOf(ServiceUnavailableException);
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    await expect(new PhotoSizesService().sized(PATH, '400')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('shrinks at most three photos at once', async () => {
    configured();
    vi.stubEnv('SUPABASE_STORAGE_BUCKET', 'farm-photos');
    storage({ [`${STORE}/${encodeURI(PATH)}`]: Buffer.from('big') });
    const svc = new PhotoSizesService();
    let running = 0;
    let most = 0;
    svc.shrink = vi.fn(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return Buffer.from('made');
    });
    const all = await Promise.all(Array.from({ length: 7 }, () => svc.sized(PATH, '400')));
    expect(all.every((b) => b?.toString() === 'made')).toBe(true);
    expect(most).toBe(3);
    expect(svc.shrink).toHaveBeenCalledTimes(7);
  });
});

describe('shrinkWithSharp', () => {
  it('makes a JPEG whose short side is the asked width, upright, never larger', async () => {
    const photo = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#4a7' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const small = await shrinkWithSharp(photo, 400);
    const meta = await sharp(small).metadata();
    expect(meta.format).toBe('jpeg');
    // Orientation 6 = turned a quarter: upright it is 2000 wide × 3000 high.
    expect([meta.width, meta.height]).toEqual([400, 600]);
    expect(meta.orientation).toBeUndefined();
    expect(small.length).toBeLessThan(photo.length);
    const tiny = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#fff' } }).png().toBuffer();
    const same = await sharp(await shrinkWithSharp(tiny, 400)).metadata();
    expect([same.width, same.height]).toEqual([200, 100]);
  });
});
