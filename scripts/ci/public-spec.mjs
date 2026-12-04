// The public API's OpenAPI document must only ever grow: outside sites
// build on it. Builds it from the compiled app (run `npm run build` first)
// and compares it with the committed docs/public-openapi.json.
//
//   node scripts/ci/public-spec.mjs          check (CI)
//   node scripts/ci/public-spec.mjs --write  save the current document
//
// A path, method, parameter, answer field or enum value that was in the
// committed copy and is gone (or changed type) fails as BREAKING. Anything
// new fails too, until the copy is updated with --write in the same change,
// so the committed file always matches what /v1/public/docs-json serves.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FILE = 'docs/public-openapi.json';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost:5432/unused';
const { NestFactory } = require('@nestjs/core');
const { FastifyAdapter } = require('@nestjs/platform-fastify');
const { AppModule } = require('../../dist/app.module');
const { publicDocument } = require('../../dist/common/http/openapi');

// preview: modules are read, nothing starts (no database connection).
const app = await NestFactory.create(AppModule, new FastifyAdapter(), { preview: true, logger: false });
app.setGlobalPrefix('v1');
const current = JSON.parse(JSON.stringify(publicDocument(app)));
await app.close();

if (process.argv.includes('--write')) {
  writeFileSync(FILE, `${JSON.stringify(current, null, 2)}\n`);
  console.log(`Saved ${FILE}`);
  process.exit(0);
}

const saved = JSON.parse(readFileSync(FILE, 'utf8'));
const breaking = [];
const added = [];

/** Every leaf of a document as "a.b.c" → value, with parameters and enums keyed by name. */
function leaves(node, path = '', out = new Map()) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => {
      const key = v && typeof v === 'object' && 'name' in v && 'in' in v ? `${v.in}:${v.name}` : typeof v === 'object' ? String(i) : `=${v}`;
      leaves(v, `${path}[${key}]`, out);
    });
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) leaves(v, path ? `${path}.${k}` : k, out);
  } else {
    out.set(path, node);
  }
  return out;
}

// Wording (descriptions, titles, version) may change freely; the shape may only grow.
const wording = /(^|\.)(description|summary|title|version|example)$/;
const before = leaves(saved);
const after = leaves(current);
for (const [k, v] of before) {
  if (wording.test(k)) continue;
  if (!after.has(k)) breaking.push(`removed: ${k}`);
  else if (after.get(k) !== v && !/\.required\[/.test(k)) breaking.push(`changed: ${k} (${JSON.stringify(v)} → ${JSON.stringify(after.get(k))})`);
}
for (const k of after.keys()) if (!before.has(k)) added.push(k);
const reworded = [...before].some(([k, v]) => wording.test(k) && after.get(k) !== v);

if (breaking.length) {
  console.log('BREAKING changes to the public API (outside sites rely on it; add a new path instead):');
  for (const b of breaking.slice(0, 50)) console.log(`  ${b}`);
  process.exit(1);
}
if (added.length || reworded) {
  console.log(`The public API document changed (${added.length} additions${reworded ? ', reworded' : ''}). Run:`);
  console.log('  npm run build && node scripts/ci/public-spec.mjs --write');
  console.log('and commit docs/public-openapi.json in the same change.');
  for (const a of added.slice(0, 50)) console.log(`  added: ${a}`);
  process.exit(1);
}
console.log('Public API document matches docs/public-openapi.json.');
