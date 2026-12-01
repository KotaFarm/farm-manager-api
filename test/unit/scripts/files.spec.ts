import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { arg, filesByName, uploadPhoto } from '../../../scripts/import/files';

describe('AppSheet import file helpers', () => {
  it('reads --name values from the command line', () => {
    expect(arg('farm', ['node', 's', '--farm', 'kovana'])).toBe('kovana');
    expect(arg('farm', ['node', 's'])).toBeUndefined();
  });

  it('finds photo files in nested folders by name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'appsheet-'));
    mkdirSync(join(dir, 'Daily Work_Images'));
    writeFileSync(join(dir, 'Daily Work_Images', 'a.jpg'), 'x');
    writeFileSync(join(dir, 'top.png'), 'y');
    const files = filesByName(dir);
    expect(files.get('a.jpg')).toBe(join(dir, 'Daily Work_Images', 'a.jpg'));
    expect(files.get('top.png')).toBe(join(dir, 'top.png'));
    expect(filesByName(undefined).size).toBe(0);
  });

  it('uploads to <farm>/<folder>/<name> with the service key and returns the public URL', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://x.supabase.co/');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'srk');
    vi.stubEnv('SUPABASE_STORAGE_BUCKET', '');
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetch);
    const url = await uploadPhoto('f1', 'activities/appsheet', '1-1.jpg', Buffer.from('img'), 'image/jpeg');
    expect(url).toBe('https://x.supabase.co/storage/v1/object/public/farm-photos/f1/activities/appsheet/1-1.jpg');
    expect(fetch).toHaveBeenCalledWith(
      'https://x.supabase.co/storage/v1/object/farm-photos/f1/activities/appsheet/1-1.jpg',
      expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer srk', 'x-upsert': 'true' }) }),
    );
  });

  it('fails clearly without credentials or when storage refuses', async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    await expect(uploadPhoto('f', 'a', 'n', Buffer.from(''), 'image/jpeg')).rejects.toThrow('Set SUPABASE_URL');
    vi.stubEnv('SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'srk');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' }));
    await expect(uploadPhoto('f', 'a', 'n', Buffer.from(''), 'image/jpeg')).rejects.toThrow('(400): bad');
  });
});

describe('storage settings', () => {
  it('treat blank values as missing and default the bucket', async () => {
    const { storageConfig } = await import('../../../scripts/import/files');
    vi.stubEnv('SUPABASE_URL', 'https://x.supabase.co//');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '  ');
    expect(() => storageConfig()).toThrow('Set SUPABASE_URL');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', ' srk ');
    vi.stubEnv('SUPABASE_STORAGE_BUCKET', ' photos ');
    expect(storageConfig()).toEqual({ base: 'https://x.supabase.co', key: 'srk', bucket: 'photos' });
  });
});
