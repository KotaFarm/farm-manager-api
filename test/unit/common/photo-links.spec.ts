import { describe, expect, it, vi } from 'vitest';
import {
  LINK_DAYS,
  apiOrigin,
  canonicalizeBody,
  createPhotoBodyHook,
  createPhotoLinksHook,
  linkExpiry,
  photoLinkConfig,
  safePath,
  signature,
  toCanonical,
  signScope,
  toSignedLinks,
  validSignature,
} from '../../../src/common/http/photo-links';

const ENV = { SUPABASE_URL: 'https://proj.supabase.co/', WORKER_JWT_SECRET: 'x'.repeat(32) };
const cfg = photoLinkConfig(ENV)!;
const FARM = '608fa00d-e003-40d7-88b4-ca95b0c24c22';
const PATH = `${FARM}/activities/2026-12/a1b2.jpg`;
const STORED = `https://proj.supabase.co/storage/v1/object/public/farm-photos/${PATH}`;
const NOW = Date.UTC(2026, 11, 2, 10, 30);
const API = 'https://api.example';

describe('photo links', () => {
  it('needs storage and a long secret; the bucket can be renamed', () => {
    expect(photoLinkConfig({ WORKER_JWT_SECRET: 'x'.repeat(32) })).toBeNull();
    expect(photoLinkConfig({ SUPABASE_URL: 'https://p.co', WORKER_JWT_SECRET: 'short' })).toBeNull();
    expect(photoLinkConfig({ ...ENV, SUPABASE_STORAGE_BUCKET: 'pics' })!.prefix).toBe('https://proj.supabase.co/storage/v1/object/public/pics/');
    expect(photoLinkConfig()).toBeNull(); // tests have no storage set up
  });

  it('links last until the end of the week (UTC) plus a week, and stay the same all week (so caches hold)', () => {
    // NOW is Wednesday 2 Dec 2026; the week ends at Monday 7 Dec, 00:00 UTC.
    const e = linkExpiry(NOW);
    expect(e * 1000).toBe(Date.UTC(2026, 11, 7 + LINK_DAYS));
    expect(linkExpiry(Date.UTC(2026, 10, 30, 0, 0))).toBe(e); // Monday, first minute
    expect(linkExpiry(Date.UTC(2026, 11, 6, 23, 59))).toBe(e); // Sunday, last minute
    expect(linkExpiry(Date.UTC(2026, 11, 7, 0, 0))).toBe(e + 7 * 86400); // next week: new links
  });

  it('swaps stored photo addresses for signed API links, and back', () => {
    const json = JSON.stringify({ photos: [{ url: STORED }], other: 'https://elsewhere.com/x.jpg' });
    const out = toSignedLinks(json, cfg, API, NOW);
    const link = (JSON.parse(out) as { photos: { url: string }[] }).photos[0].url;
    const e = linkExpiry(NOW);
    expect(link).toBe(`${API}/v1/photos?p=${encodeURIComponent(PATH)}&e=${e}&s=${signature(cfg, PATH, e)}`);
    expect(out).toContain('https://elsewhere.com/x.jpg'); // not ours: untouched
    expect(toCanonical(link, cfg)).toBe(STORED);
    expect(toSignedLinks('no photos here', cfg, API, NOW)).toBe('no photos here');
  });

  it('handles imported names with spaces (stored URI-encoded), and ends a path at a comma or quote', () => {
    const spaced = `${cfg.prefix}${FARM}/harvests/Harvest%20Images/a%20b.jpg`;
    const out = toSignedLinks(`${spaced},next`, cfg, API, NOW);
    expect(out.endsWith(',next')).toBe(true);
    const link = out.slice(0, -',next'.length);
    expect(link).toContain(`p=${encodeURIComponent(`${FARM}/harvests/Harvest Images/a b.jpg`)}`);
    expect(toCanonical(link, cfg)).toBe(spaced); // stored exactly as before
    const broken = `${cfg.prefix}${FARM}/x%E0%A4.jpg`; // not valid URI encoding
    expect(toSignedLinks(broken, cfg, API, NOW)).toBe(broken);
    expect(toCanonical(`${API}/v1/photos?p=%E0%A4&e=1&s=abc`, cfg)).toBe(`${API}/v1/photos?p=%E0%A4&e=1&s=abc`);
  });

  it('leaves odd paths alone and refuses forged or edited links', () => {
    const odd = `${cfg.prefix}not-a-farm/x.jpg`;
    expect(toSignedLinks(odd, cfg, API, NOW)).toBe(odd);
    expect(safePath(`${FARM}/../other/x.jpg`)).toBe(false);
    expect(safePath(PATH)).toBe(true);
    const e = linkExpiry(NOW);
    const sig = signature(cfg, PATH, e);
    expect(validSignature(cfg, PATH, e, sig)).toBe(true);
    expect(validSignature(cfg, PATH, e + 1, sig)).toBe(false);
    expect(validSignature(cfg, `${FARM}/other.jpg`, e, sig)).toBe(false);
    expect(validSignature(cfg, PATH, e, 'short')).toBe(false);
    const forged = `${API}/v1/photos?p=${encodeURIComponent(`${FARM}/other.jpg`)}&e=${e}&s=${sig}`;
    expect(toCanonical(forged, cfg)).toBe(forged); // not turned into an address
    const sneaky = `${API}/v1/photos?p=${encodeURIComponent('../x')}&e=${e}&s=${sig}`;
    expect(toCanonical(sneaky, cfg)).toBe(sneaky);
    expect(toCanonical('plain text', cfg)).toBe('plain text');
  });

  it('turns links in a request body back into addresses, at any depth', () => {
    const link = JSON.parse(toSignedLinks(JSON.stringify(STORED), cfg, API, NOW)) as string;
    const body = { photos: [{ url: link, caption: 'x' }], n: 3, nested: { list: [link] }, empty: null };
    canonicalizeBody(body, cfg);
    expect(body).toEqual({ photos: [{ url: STORED, caption: 'x' }], n: 3, nested: { list: [STORED] }, empty: null });
    let deep: unknown = link;
    for (let i = 0; i < 12; i++) deep = [deep];
    expect(JSON.stringify(canonicalizeBody(deep, cfg))).toContain('/v1/photos'); // too deep: left alone
  });

  it("knows the API's own address behind Vercel", () => {
    expect(apiOrigin({ headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'kovana-farm-api.vercel.app', host: 'internal' } })).toBe('https://kovana-farm-api.vercel.app');
    expect(apiOrigin({ headers: { host: ['localhost:3000'] } })).toBe('http://localhost:3000');
    expect(apiOrigin({ headers: {} })).toBe('http://localhost');
  });

  it("a farm's answer signs only its own folder, and documents only on /v1/farm-documents", () => {
    const done = vi.fn();
    const hook = createPhotoLinksHook(cfg, () => NOW);
    const json = { getHeader: () => 'application/json' };
    const OTHER = 'https://proj.supabase.co/storage/v1/object/public/farm-photos/11111111-2222-4333-8444-555555555555/a.jpg';
    const DOC = `https://proj.supabase.co/storage/v1/object/public/farm-photos/${FARM}/documents/lease.pdf`;
    const body = JSON.stringify({ photo: STORED, note: `${OTHER} ${DOC}` });
    // A worker's work entry: their farm's photo is signed, another farm's address and an Owner's document stay dead text.
    hook({ headers: {}, url: '/v1/activities', farmContext: { farmId: FARM } }, json, body, done);
    const out = done.mock.calls[0][1] as string;
    expect(out).toContain('/v1/photos?p=');
    expect(out).toContain(OTHER);
    expect(out).toContain(DOC);
    expect(out).not.toContain(STORED);
    // The documents list signs documents.
    hook({ headers: {}, url: '/v1/farm-documents?all=true', farmContext: { farmId: FARM } }, json, JSON.stringify({ url: DOC }), done);
    expect(done.mock.calls[1][1]).not.toContain(DOC);
    expect(signScope({ headers: {}, url: '/v1/farm-documents/upload' }).documents).toBe(true);
    expect(signScope({ headers: {} })).toEqual({ farmId: undefined, documents: false });
    // No farm (public API): any farm's photo folder, as before.
    expect(toSignedLinks(JSON.stringify(OTHER), cfg, API, NOW, { documents: false })).toContain('/v1/photos?p=');
  });

  it('the answer hook signs JSON and CSV only, when set up', () => {
    const done = vi.fn();
    const reply = (type?: string) => ({ getHeader: () => type });
    const hook = createPhotoLinksHook(cfg, () => NOW);
    const req = { headers: { host: 'api.example', 'x-forwarded-proto': 'https' } };
    hook(req, reply('application/json; charset=utf-8'), `{"u":"${STORED}"}`, done);
    expect(done.mock.calls[0][1]).toContain(`${API}/v1/photos?p=`);
    hook(req, reply('text/csv'), STORED, done);
    expect(done.mock.calls[1][1]).toContain('/v1/photos?p=');
    hook(req, reply('text/html'), STORED, done);
    expect(done.mock.calls[2][1]).toBe(STORED);
    hook(req, reply(undefined), STORED, done);
    expect(done.mock.calls[3][1]).toBe(STORED);
    const buf = Buffer.from(STORED);
    hook(req, reply('application/json'), buf, done);
    expect(done.mock.calls[4][1]).toBe(buf);
    createPhotoLinksHook(null)(req, reply('application/json'), STORED, done);
    expect(done.mock.calls[5][1]).toBe(STORED);
    createPhotoLinksHook()(req, reply('application/json'), STORED, done); // defaults: not set up in tests
    expect(done.mock.calls[6][1]).toBe(STORED);
  });

  it('the body hook cleans parsed bodies, and skips everything else', () => {
    const link = JSON.parse(toSignedLinks(JSON.stringify(STORED), cfg, API, NOW)) as string;
    const done = vi.fn();
    const req: { headers: Record<string, string>; body?: unknown } = { headers: {}, body: { url: link } };
    createPhotoBodyHook(cfg)(req, {}, done);
    expect(req.body).toEqual({ url: STORED });
    const str = { headers: {}, body: link };
    createPhotoBodyHook(cfg)(str, {}, done);
    expect(str.body).toBe(link); // a raw string body isn't touched
    createPhotoBodyHook(null)({ headers: {}, body: { url: link } }, {}, done);
    createPhotoBodyHook()({ headers: {} }, {}, done);
    expect(done).toHaveBeenCalledTimes(4);
  });
});
