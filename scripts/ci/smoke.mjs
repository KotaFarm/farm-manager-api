/**
 * Post-deploy smoke tests. Exits 1 if a check fails, so the pipeline stops
 * (or rolls back) before anyone notices.
 *
 *   node scripts/ci/smoke.mjs api <api-url>
 *   node scripts/ci/smoke.mjs app <app-url> <expected-api-url>
 *
 * Env: VERCEL_BYPASS (optional) — Vercel "Protection Bypass for Automation"
 * secret, needed to reach a deployment's own URL before it is promoted.
 * APP_ORIGIN (optional) — origin to test CORS with, e.g. the live app's
 * address while testing a not-yet-promoted deployment (whose own random
 * address the API's CORS_ORIGIN doesn't list).
 * EXPECT_DRIVE_COPY=on (optional) — the API must report the Google Drive
 * settings (DRIVE_COPY_URL / DRIVE_COPY_SECRET) as set: deploy-env.yml sets
 * it when those GitHub secrets exist, so a deploy that lost them fails.
 * Retries a few times because a fresh serverless deploy can start slowly.
 */
const [kind, rawUrl, rawApi] = process.argv.slice(2);
const base = (rawUrl ?? '').replace(/\/+$/, '');
const expectedApi = (rawApi ?? '').replace(/\/+$/, '');
if (!['api', 'app'].includes(kind) || !base || (kind === 'app' && !expectedApi)) {
  console.error('Usage: smoke.mjs api <api-url> | smoke.mjs app <app-url> <expected-api-url>');
  process.exit(2);
}

const headers = process.env.VERCEL_BYPASS ? { 'x-vercel-protection-bypass': process.env.VERCEL_BYPASS } : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, init = {}) {
  let last;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { ...headers, ...init.headers }, redirect: 'follow' });
      if (res.status < 500) return res;
      last = new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    } catch (err) {
      last = err;
    }
    if (attempt < 5) await sleep(attempt * 3000);
  }
  throw last;
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

const apiChecks = {
  'database is reachable (/v1/health/ready)': async () => {
    const res = await get(`${base}/v1/health/ready`);
    const body = await res.json().catch(() => ({}));
    expect(res.status === 200 && body.database === 'ok', `got ${res.status} ${JSON.stringify(body)}`);
  },
  'Google Drive copy is set up when expected (/v1/health/ready driveCopy)': async () => {
    if (process.env.EXPECT_DRIVE_COPY !== 'on') return;
    // Right after promote the live address can still answer from the old
    // version for a moment, which has no driveCopy field: wait for it.
    let body = {};
    for (let attempt = 1; attempt <= 6; attempt++) {
      body = await (await get(`${base}/v1/health/ready`)).json().catch(() => ({}));
      if (body.driveCopy !== undefined) break;
      await sleep(5000);
    }
    expect(body.driveCopy !== 'off', 'driveCopy is off (DRIVE_COPY_URL / DRIVE_COPY_SECRET missing on Vercel?)');
  },
  'API docs are hidden on the live API (/docs → 404)': async () => {
    const res = await get(`${base}/docs`);
    expect(res.status === 404, `got ${res.status}, expected 404`);
  },
  'protected endpoints refuse anonymous callers (/v1/farms → 401)': async () => {
    const res = await get(`${base}/v1/farms`);
    expect(res.status === 401, `got ${res.status}, expected 401`);
  },
};

const appChecks = {
  'app page loads': async () => {
    const res = await get(`${base}/`);
    expect(res.status === 200, `got ${res.status}`);
  },
  'app has the right API address built in': async () => {
    // Right after promote the live address can still answer for a moment
    // with a page and bundles that don't match yet (Dec 10 2026: a good
    // build passed this on its own address, failed it on the live one a
    // second after promote, and was rolled back). Ask again before failing.
    let scripts = [];
    for (let attempt = 1; attempt <= 6; attempt++) {
      const html = await (await get(`${base}/`)).text();
      scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1], `${base}/`).href);
      for (const src of scripts) if ((await (await get(src)).text()).includes(expectedApi)) return;
      if (attempt < 6) await sleep(5000);
    }
    expect(scripts.length > 0, 'no <script> tags in index.html');
    expect(false, `none of ${scripts.length} bundles mention ${expectedApi} (check EXPO_PUBLIC_API_URL)`);
  },
  'deep links work (/auth-callback)': async () => {
    const res = await get(`${base}/auth-callback`);
    expect(res.status === 200, `got ${res.status}`);
  },
  'API accepts calls from the app (CORS)': async () => {
    const origin = new URL(process.env.APP_ORIGIN || base).origin;
    const res = await get(`${expectedApi}/v1/farms`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });
    const allowed = res.headers.get('access-control-allow-origin');
    expect(allowed === origin || allowed === '*', `allow-origin is ${allowed} (check CORS_ORIGIN on the API)`);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(kind === 'api' ? apiChecks : appChecks)) {
  try {
    await run();
    console.log(`✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${name}: ${err.message}`);
  }
}
console.log(failed ? `${failed} smoke check(s) failed for ${base}` : `All smoke checks passed for ${base}`);
process.exit(failed ? 1 : 0);
