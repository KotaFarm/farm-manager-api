/**
 * File and photo-storage helpers shared by the AppSheet import scripts.
 * (I/O lives here; the pure parsing helpers are in ./appsheet.)
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The value after `--name` on the command line. */
export function arg(name: string, argv = process.argv): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** Every file under a folder, by file name (AppSheet names are unique). */
export function filesByName(dir: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!dir) return out;
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(name, p);
    }
  };
  walk(dir);
  return out;
}

export const IMAGE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
};

/** Storage settings for photo uploads; throws before any write if missing. */
export function storageConfig() {
  const base = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'farm-photos';
  if (!base || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to upload photos');
  return { base, key, bucket };
}

/**
 * Upload one photo to the farm-photos bucket at <farmId>/<folder>/<name>
 * (overwrites, so re-runs are safe) and return its public URL.
 */
export async function uploadPhoto(
  farmId: string,
  folder: string,
  name: string,
  bytes: Buffer,
  contentType: string,
): Promise<string> {
  const { base, key, bucket } = storageConfig();
  const path = `${farmId}/${folder}/${name}`;
  const res = await fetch(`${base}/storage/v1/object/${bucket}/${encodeURI(path)}`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': contentType, 'x-upsert': 'true' },
    body: new Uint8Array(bytes),
  });
  if (!res.ok) throw new Error(`Photo upload failed (${res.status}): ${await res.text()}`);
  return `${base}/storage/v1/object/public/${bucket}/${encodeURI(path)}`;
}
