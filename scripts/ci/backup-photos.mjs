#!/usr/bin/env node
// Downloads every file in the photo bucket into a folder, for the weekly
// encrypted photo backup (.github/workflows/backup.yml).
// Usage: SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/ci/backup-photos.mjs <dir> [--with-appsheet] [--with-videos]
//
// Skips the AppSheet imports (`<farm>/…/appsheet/…`, ~500 camera originals,
// ~1.7 GB) unless --with-appsheet: they are copies of the files in the farm's
// AppSheet Google Drive folder, and downloading them every week alone would
// use more than the Supabase free plan's 5.5 GB monthly egress. Skips
// videos (`<farm>/videos/…`) unless --with-videos, for the same reason: the
// phones send each one to the farm's Google Drive.
// This repo is public: prints counts only, never names or paths.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const base = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'farm-photos';
const out = process.argv[2];
const withAppsheet = process.argv.includes('--with-appsheet');
const withVideos = process.argv.includes('--with-videos');
if (!base || !key || !out) {
  console.error('Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and an output folder.');
  process.exit(1);
}
const headers = { apikey: key, Authorization: `Bearer ${key}` };

/** Every file path under `prefix` (folders have no id). */
async function list(prefix) {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${base}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`Listing failed (${res.status})`);
    const page = await res.json();
    for (const item of page) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (!prefix && item.name === 'sizes') continue; // small copies the API remakes (photo-sizes.service.ts)
      if (!item.id && item.name === 'appsheet' && !withAppsheet) continue; // copies of the AppSheet Drive folder (see top)
      if (!item.id && item.name === 'videos' && !withVideos) continue; // the phones send each video to the farm's Drive (see top)
      if (item.id) files.push(path);
      else files.push(...(await list(path)));
    }
    if (page.length < 1000) return files;
  }
}

const files = await list('');
let bytes = 0;
let failed = 0;
const queue = [...files];
async function worker() {
  for (let path = queue.shift(); path; path = queue.shift()) {
    const res = await fetch(`${base}/storage/v1/object/authenticated/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`, { headers });
    if (!res.ok) {
      failed += 1;
      continue;
    }
    const data = Buffer.from(await res.arrayBuffer());
    const target = join(out, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
    bytes += data.length;
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`Photos: ${files.length - failed} saved (${(bytes / 1e6).toFixed(1)} MB), ${failed} failed.`);
if (failed) process.exit(1);
