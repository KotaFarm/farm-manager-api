// Runs after `expo export --platform web` (see vercel.json buildCommand):
//  1. writes dist/sw.js from web/sw.js with this build's files to save offline;
//  2. adds a preconnect to the API in dist/index.html, so the phone opens the
//     API connection while the app's JavaScript is still downloading.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const all = files(dist).map((p) => ({ url: '/' + relative(dist, p).split(sep).join('/'), size: statSync(p).size }));
const inPage = new Set([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]));

// Everything the app needs to open and show any screen. Big lazy chunks that
// only some people use (Google sign-in for owners) are saved on first use instead.
const LAZY_LIMIT = 100 * 1024;
const precache = [
  '/',
  ...all
    .filter(({ url }) => !['/index.html', '/sw.js', '/metadata.json'].includes(url) && !url.endsWith('.map'))
    // Expo Router's own error/sitemap pictures: rarely shown, saved on use.
    .filter(({ url }) => !url.startsWith('/assets/node_modules/'))
    .filter(({ url, size }) => inPage.has(url) || !url.endsWith('.js') || size <= LAZY_LIMIT)
    .map(({ url }) => url),
].sort();

const version = createHash('sha256')
  .update(html)
  .update(precache.join('\n'))
  .digest('hex')
  .slice(0, 12);

const sw = readFileSync(join(root, 'web/sw.js'), 'utf8')
  .replace("'__VERSION__'", JSON.stringify(version))
  .replace('__PRECACHE__', JSON.stringify(precache));
writeFileSync(join(dist, 'sw.js'), sw);

const api = (process.env.EXPO_PUBLIC_API_URL || '').replace(/\/+$/, '');
if (api.startsWith('https://')) {
  const origin = new URL(api).origin;
  writeFileSync(
    join(dist, 'index.html'),
    html.replace('</title>', `</title>\n    <link rel="preconnect" href="${origin}" crossorigin />`),
  );
}
console.log(`sw.js ${version}: ${precache.length} files saved for offline`);
