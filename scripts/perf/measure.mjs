// Measures the live app and API the way a phone on weak 3G sees them.
// Run by .github/workflows/tools.yml (tool "performance") (needs `puppeteer` installed next to it).
//   node scripts/perf/measure.mjs <app-url> <api-url>
// Prints a Markdown table to stdout (and to $GITHUB_STEP_SUMMARY in CI).
import { appendFileSync } from 'node:fs';
import puppeteer from 'puppeteer';

const APP = (process.argv[2] ?? 'https://kovana-farm-app.vercel.app').replace(/\/+$/, '');
const API = (process.argv[3] ?? 'https://kovana-farm-api.vercel.app').replace(/\/+$/, '');

// "Weak farm signal": 3G-like. 300 ms round trip, 750 kbit/s down, 250 kbit/s up.
const NET = { offline: false, latency: 300, downloadThroughput: (750 * 1024) / 8, uploadThroughput: (250 * 1024) / 8 };
// A mid-range phone runs JS about 4x slower than a CI machine.
const CPU = 4;

const lines = [];
const out = (s = '') => { lines.push(s); console.log(s); };
const ms = (n) => `${Math.round(n)} ms`;
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function timeFetch(url, init) {
  const t = performance.now();
  const res = await fetch(url, init);
  const body = await res.arrayBuffer();
  return { ms: performance.now() - t, status: res.status, bytes: body.byteLength, headers: res.headers };
}

async function loadApp(page, cdp, label) {
  let bytes = 0, requests = 0, fromCache = 0;
  const onDone = (e) => { bytes += e.encodedDataLength; };
  const onResp = (e) => { requests++; if (e.response.fromDiskCache || e.response.fromServiceWorker || e.response.fromPrefetchCache) fromCache++; };
  cdp.on('Network.loadingFinished', onDone);
  cdp.on('Network.responseReceived', onResp);
  const t = performance.now();
  let ok = true;
  try {
    await page.goto(APP + '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(
      () => !document.querySelector('.splash') && (document.querySelector('#root')?.innerText ?? '').trim().length > 0,
      { timeout: 120_000, polling: 50 },
    );
  } catch (e) {
    ok = false;
  }
  const took = performance.now() - t;
  await new Promise((r) => setTimeout(r, 1500)); // let late requests (fonts) finish for the byte count
  cdp.off('Network.loadingFinished', onDone);
  cdp.off('Network.responseReceived', onResp);
  return { label, ok, ms: took, bytes, requests, fromCache };
}

const browser = await puppeteer.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
const cdp = await page.createCDPSession();
await cdp.send('Network.enable');
await cdp.send('Network.clearBrowserCache');
await cdp.send('Network.emulateNetworkConditions', NET);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

const runs = [];
runs.push(await loadApp(page, cdp, 'First visit (empty cache)'));
runs.push(await loadApp(page, cdp, 'Next visit (cached)'));
runs.push(await loadApp(page, cdp, 'Next visit again'));
await cdp.send('Network.emulateNetworkConditions', { ...NET, offline: true });
runs.push(await loadApp(page, cdp, 'Open with no signal'));
await browser.close();

out(`### App open time, weak 3G (300 ms RTT, 750 kbit/s) and ${CPU}x slower CPU`);
out('');
out('| Visit | Opens in | Downloaded | Requests (from cache) |');
out('|---|---|---|---|');
for (const r of runs) out(`| ${r.label} | ${r.ok ? ms(r.ms) : '**fails**'} | ${kb(r.bytes)} | ${r.requests} (${r.fromCache}) |`);

if (process.env.APP_ONLY) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  process.exit(0);
}

// ── Static asset headers ──
const html = await (await fetch(APP + '/')).text();
const scripts = [...html.matchAll(/src="(\/_expo[^"]+)"/g)].map((m) => m[1]);
out('');
out('### Asset caching');
out('');
out('| File | Size (compressed) | Cache-Control |');
out('|---|---|---|');
const htmlRes = await fetch(APP + '/', { headers: { 'accept-encoding': 'br, gzip' } });
out(`| / (index.html) | ${kb((await htmlRes.arrayBuffer()).byteLength)} | ${htmlRes.headers.get('cache-control')} |`);
for (const s of scripts) {
  const r = await fetch(APP + s, { headers: { 'accept-encoding': 'br, gzip' } });
  const len = Number(r.headers.get('content-length') ?? 0) || (await r.arrayBuffer()).byteLength;
  out(`| ${s.split('/').pop().replace(/-[0-9a-f]{32}/, '')} | ${kb(len)} ${r.headers.get('content-encoding') ?? ''} | ${r.headers.get('cache-control')} |`);
}

// ── API ──
out('');
out('### API from this runner (no throttling; the runner is not in India, so compare before vs after, not absolute)');
out('');
out('| Call | Median of 7 | First call | Notes |');
out('|---|---|---|---|');
for (const [label, path, init] of [
  ['GET /v1/health (no DB)', '/v1/health', {}],
  ['GET /v1/health/ready (1 DB trip)', '/v1/health/ready', {}],
  ['OPTIONS preflight', '/v1/zones', { method: 'OPTIONS', headers: { origin: APP, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization,x-farm-id' } }],
]) {
  const xs = [];
  let first;
  for (let i = 0; i < 7; i++) {
    const r = await timeFetch(API + path, init);
    if (i === 0) first = r;
    xs.push(r.ms);
  }
  const note = path === '/v1/zones' ? `max-age ${first.headers.get('access-control-max-age') ?? 'none'}` : `status ${first.status}`;
  out(`| ${label} | ${ms(median(xs))} | ${ms(first.ms)} | ${note} |`);
}

// The endpoint list (/docs-json) is hidden on the live API; measure it only where it's served.
const docs = await fetch(API + '/docs-json', { headers: { 'accept-encoding': 'br, gzip' } });
if (docs.ok) {
  out(`| GET /docs-json (large JSON) | | | content-encoding ${docs.headers.get('content-encoding') ?? 'none'}, ${kb((await docs.arrayBuffer()).byteLength)} |`);
  const tag = docs.headers.get('etag');
  if (tag) {
    const again = await timeFetch(API + '/docs-json', { headers: { 'if-none-match': tag } });
    out(`| GET /docs-json again, unchanged | ${ms(again.ms)} | | status ${again.status}, ${again.bytes} bytes (ETag) |`);
  }
}

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
