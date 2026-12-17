/**
 * File documents someone gave us outside the app (lab reports sent on
 * WhatsApp, a report Claude wrote…) into the farm's Documents, the same way
 * the app does: the file goes to the private bucket under
 * `<farmId>/documents/`, a `farm_documents` row points at it, and any lab
 * results it holds (`soil_tests`) or Claude report (`farm_health_reports`)
 * get its `document_id`.
 *
 * The files reach the server through a short-lived staging table that an
 * operator fills with SQL (this repository is public, so files are never
 * committed in the clear):
 *
 *   CREATE TABLE IF NOT EXISTS staged_documents (
 *     id serial PRIMARY KEY, farm_slug text NOT NULL, title text NOT NULL,
 *     kind text NOT NULL, content_type text NOT NULL, notes text,
 *     data bytea, source_url text, aes_key text,
 *     soil_test_ids bigint[] NOT NULL DEFAULT '{}',
 *     report_ids bigint[] NOT NULL DEFAULT '{}', dated_on date,
 *     zone_id bigint);
 *   ALTER TABLE staged_documents ENABLE ROW LEVEL SECURITY;
 *
 * `dated_on` is the date written on the document (the app sorts by it) and
 * `zone_id` the zone it is about; both optional, and tables staged before
 * they existed still work.
 *
 * Either `data` holds the file, or `source_url` is where to fetch it
 * (e.g. a temporary branch) encrypted with AES-256-GCM under `aes_key`
 * (hex; the file is iv(12) | tag(16) | ciphertext). The key lives only in
 * this private table, which is dropped once everything is filed.
 *
 * Each filed row is deleted from it, and the table is dropped once empty.
 *
 *   npm run documents:file -- [--dry-run]
 *
 * Uses DATABASE_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Prints
 * counts only. GitHub Actions → "Tools (run by hand)" → file-documents runs it.
 */
import 'dotenv/config';
import { createDecipheriv, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { DOCUMENT_KINDS } from '../src/modules/farm-definition/kinds';
import { DOCUMENT_TYPES } from '../src/modules/uploads/uploads.service';
import { storageConfig } from './import/files';

const prisma = new PrismaClient();

type Staged = {
  id: number;
  farm_slug: string;
  title: string;
  kind: string;
  content_type: string;
  notes: string | null;
  data: Buffer | null;
  source_url: string | null;
  aes_key: string | null;
  soil_test_ids: bigint[];
  report_ids: bigint[];
  dated_on?: Date | null;
  zone_id?: bigint | null;
};

/** The staged file's bytes: as stored, or fetched and decrypted. Null when unreadable. */
async function fileOf(row: Staged): Promise<Buffer | null> {
  if (row.data?.length) return row.data;
  if (!row.source_url?.startsWith('https://') || !row.aes_key) return null;
  const res = await fetch(row.source_url).catch(() => null);
  if (!res?.ok) return null;
  const box = Buffer.from(await res.arrayBuffer());
  try {
    const d = createDecipheriv('aes-256-gcm', Buffer.from(row.aes_key, 'hex'), box.subarray(0, 12));
    d.setAuthTag(box.subarray(12, 28));
    return Buffer.concat([d.update(box.subarray(28)), d.final()]);
  } catch {
    return null;
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const [{ exists }] = await prisma.$queryRaw<{ exists: boolean }[]>`SELECT to_regclass('public.staged_documents') IS NOT NULL AS exists`;
  if (!exists) {
    console.log('Nothing staged.');
    return;
  }
  const rows = await prisma.$queryRaw<Staged[]>`SELECT * FROM staged_documents ORDER BY id`;
  const { base, key, bucket } = storageConfig();
  const stats = { staged: rows.length, filed: 0, skipped: 0, linkedTests: 0, linkedReports: 0 };

  for (const row of rows) {
    const ext = DOCUMENT_TYPES[row.content_type as keyof typeof DOCUMENT_TYPES];
    const farm = await prisma.farm.findUnique({ where: { slug: row.farm_slug }, select: { id: true } });
    const data = ext && row.kind in DOCUMENT_KINDS && farm ? await fileOf(row) : null;
    if (!data || !farm) {
      stats.skipped++;
      continue;
    }
    if (dryRun) continue;

    const path = `${farm.id}/documents/${randomUUID()}.${ext}`;
    const res = await fetch(`${base}/storage/v1/object/${bucket}/${path}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': row.content_type, 'x-upsert': 'false' },
      body: new Uint8Array(data),
    }).catch(() => null);
    if (!res?.ok) {
      stats.skipped++;
      continue;
    }
    await prisma.$transaction(async (tx) => {
      const doc = await tx.farmDocument.create({
        data: {
          farmId: farm.id,
          title: row.title.trim().slice(0, 120),
          kind: row.kind,
          url: `${base}/storage/v1/object/public/${bucket}/${path}`,
          contentType: row.content_type,
          notes: row.notes,
          datedOn: row.dated_on ?? null,
          // Only a zone of this farm.
          zoneId: row.zone_id && (await tx.zone.findFirst({ where: { id: row.zone_id, farmId: farm.id }, select: { id: true } })) ? row.zone_id : null,
        },
        select: { id: true },
      });
      const tests = await tx.soilTest.updateMany({ where: { farmId: farm.id, id: { in: row.soil_test_ids } }, data: { documentId: doc.id } });
      const reports = await tx.farmHealthReport.updateMany({ where: { farmId: farm.id, id: { in: row.report_ids } }, data: { documentId: doc.id } });
      await tx.$executeRaw`DELETE FROM staged_documents WHERE id = ${row.id}`;
      stats.filed++;
      stats.linkedTests += tests.count;
      stats.linkedReports += reports.count;
    });
  }

  if (!dryRun) {
    const [{ left }] = await prisma.$queryRaw<{ left: number }[]>`SELECT count(*)::int AS left FROM staged_documents`;
    if (left === 0) await prisma.$executeRaw`DROP TABLE staged_documents`;
  }
  console.log(JSON.stringify({ dryRun, ...stats }));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : 'failed');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
