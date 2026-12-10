#!/usr/bin/env node
// Weekly check of everything that can expire or stop working by itself
// (.github/workflows/renewals.yml, docs/RENEWALS.md). Each check answers
// ok / warn / fail with a short reason and, where one exists, the date it
// runs out. Nothing secret is printed: this repo and its logs are public.
//
//   node scripts/ci/renewals.mjs <report.md>
//
// Writes a Markdown report to <report.md> and exits 1 when anything needs a
// person (fail, or an expiry within its warning window). Needs Node 22
// (fetch, node:tls, node:crypto); no npm install.
//
// Env (each check is skipped, as "not set", when its secret is missing):
//   SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF
//   PROD_SUPABASE_URL, PROD_SUPABASE_SERVICE_ROLE_KEY
//   VERCEL_TOKEN, EXPO_TOKEN, EXPO_PROJECT (@owner/slug)
//   GOOGLE_SERVICE_ACCOUNT_JSON
//   TLS_HOSTS (comma-separated), DOMAINS (comma-separated, .com only)
//   RENEWAL_DATES_FILE (JSON list of { what, date, warnDays, how })

import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:tls';
import { createSign } from 'node:crypto';

const DAY = 86_400_000;
const env = process.env;
const results = [];

const daysLeft = (when) => Math.floor((new Date(when).getTime() - Date.now()) / DAY);
const day = (when) => new Date(when).toISOString().slice(0, 10);

function add(what, status, detail, how = '') {
  results.push({ what, status, detail, how });
}

/** ok above warnDays, warn at or below it, fail once past. */
function expiry(what, when, warnDays, how) {
  const left = daysLeft(when);
  const status = left < 0 ? 'fail' : left <= warnDays ? 'warn' : 'ok';
  add(what, status, left < 0 ? `expired on ${day(when)}` : `${left} days left (${day(when)})`, status === 'ok' ? '' : how);
}

async function get(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, body };
}

async function check(what, fn, how) {
  try {
    await fn();
  } catch (e) {
    add(what, 'fail', String(e?.message ?? e).slice(0, 160), how);
  }
}

// ---- Tokens kept as GitHub secrets ----------------------------------------

async function supabase() {
  const how = 'supabase.com/dashboard/account/tokens → Generate new token, Expires: Never → GitHub secret SUPABASE_ACCESS_TOKEN';
  if (!env.SUPABASE_ACCESS_TOKEN) return add('Supabase access token', 'warn', 'not set', how);
  await check('Supabase access token', async () => {
    const r = await get(`https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}`, {
      headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` },
    });
    if (r.status === 401 || r.status === 403) return add('Supabase access token', 'fail', `refused (HTTP ${r.status}): expired or revoked`, how);
    if (r.status !== 200) return add('Supabase access token', 'warn', `HTTP ${r.status}`, how);
    add('Supabase access token', 'ok', 'accepted');
    // Free-plan projects pause after a week without use; a paused one answers nothing.
    const state = r.body?.status ?? 'unknown';
    add('Supabase project running', state === 'ACTIVE_HEALTHY' ? 'ok' : 'fail', state,
      state === 'ACTIVE_HEALTHY' ? '' : 'supabase.com/dashboard → the project → Restore / Resume');
  }, how);
}

async function serviceRole() {
  const how = 'Supabase → Project Settings → API Keys → copy the secret (service_role) key → GitHub secret PROD_SUPABASE_SERVICE_ROLE_KEY and Vercel env SUPABASE_SERVICE_ROLE_KEY';
  if (!env.PROD_SUPABASE_URL || !env.PROD_SUPABASE_SERVICE_ROLE_KEY) return add('Supabase server key', 'warn', 'not set', how);
  await check('Supabase server key', async () => {
    const key = env.PROD_SUPABASE_SERVICE_ROLE_KEY;
    const headers = key.startsWith('sb_secret_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
    const r = await get(`${env.PROD_SUPABASE_URL.replace(/\/$/, '')}/storage/v1/bucket/farm-photos`, { headers });
    add('Supabase server key', r.status === 200 ? 'ok' : 'fail', r.status === 200 ? 'accepted' : `refused (HTTP ${r.status})`, r.status === 200 ? '' : how);
  }, how);
}

async function vercel() {
  const how = 'vercel.com/account/settings/tokens → Create Token, scope Kovana team, Expiration: No expiration → GitHub secret VERCEL_TOKEN';
  if (!env.VERCEL_TOKEN) return add('Vercel token', 'warn', 'not set', how);
  await check('Vercel token', async () => {
    const r = await get('https://api.vercel.com/v5/user/tokens/current', { headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}` } });
    if (r.status !== 200) return add('Vercel token', 'fail', `refused (HTTP ${r.status}): expired or revoked`, how);
    const exp = r.body?.token?.expiresAt;
    if (exp) expiry('Vercel token', exp, 30, how);
    else add('Vercel token', 'ok', 'accepted, never expires');
  }, how);
}

async function expo() {
  const how = 'expo.dev → Account settings → Access tokens → Create (no expiry) → GitHub secret EXPO_TOKEN';
  if (!env.EXPO_TOKEN) return add('Expo token', 'warn', 'not set', how);
  const gql = (query, variables = {}) => get('https://api.expo.dev/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.EXPO_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  await check('Expo token', async () => {
    const me = await gql('{ meActor { __typename } }');
    if (me.status !== 200 || !me.body?.data?.meActor) return add('Expo token', 'fail', `refused (HTTP ${me.status})`, how);
    add('Expo token', 'ok', 'accepted');
  }, how);
  if (results.at(-1).status !== 'ok' || !env.EXPO_PROJECT) return;

  // The iPhone build's signing certificate and App Store profile live on Expo
  // (worker-app/AGENTS.md → iPhone / TestFlight). Both run out after a year.
  const renew = 'On a Mac in worker-app/: npx eas-cli@latest credentials -p ios → production → let it make a new one (or run the iPhone build: it offers to). Phones already installed keep working; only new store builds need it.';
  await check('Apple signing (via Expo)', async () => {
    const r = await gql(`query ($n: String!) { app { byFullName(fullName: $n) { iosAppCredentials {
      iosAppBuildCredentialsList { iosDistributionType
        distributionCertificate { validityNotAfter }
        provisioningProfile { expiration } } } } } }`, { n: env.EXPO_PROJECT });
    const creds = r.body?.data?.app?.byFullName?.iosAppCredentials;
    if (!Array.isArray(creds)) return add('Apple signing (via Expo)', 'warn', `couldn't read (HTTP ${r.status})`, 'Check expo.dev → project → Credentials → iOS');
    const builds = creds.flatMap((c) => c.iosAppBuildCredentialsList ?? []).filter((b) => b.iosDistributionType === 'APP_STORE');
    if (!builds.length) return add('Apple signing (via Expo)', 'warn', 'no App Store credentials on Expo', renew);
    for (const b of builds) {
      if (b.distributionCertificate?.validityNotAfter) expiry('Apple distribution certificate', b.distributionCertificate.validityNotAfter, 30, renew);
      if (b.provisioningProfile?.expiration) expiry('Apple App Store provisioning profile', b.provisioningProfile.expiration, 30, renew);
    }
  }, renew);
}

async function google() {
  const how = 'Google Cloud → IAM → Service accounts → the AppSheet import account → Keys → Add key (JSON) → GitHub secret GOOGLE_SERVICE_ACCOUNT_JSON, then delete the old key';
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) return add('Google service account key', 'warn', 'not set', how);
  await check('Google service account key', async () => {
    const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
      iss: sa.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600,
    })}`;
    const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
    const r = await get('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
    });
    add('Google service account key', r.status === 200 ? 'ok' : 'fail', r.status === 200 ? 'accepted' : `refused (HTTP ${r.status}, ${r.body?.error ?? ''})`, r.status === 200 ? '' : how);
  }, how);
}

// ---- Web addresses -------------------------------------------------------

function certEnd(host) {
  return new Promise((resolve, reject) => {
    const s = connect({ host, port: 443, servername: host, timeout: 15_000 }, () => {
      const end = s.getPeerCertificate()?.valid_to;
      s.end();
      end ? resolve(end) : reject(new Error('no certificate'));
    });
    s.on('timeout', () => { s.destroy(); reject(new Error('timed out')); });
    s.on('error', reject);
  });
}

async function tls() {
  for (const host of (env.TLS_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)) {
    // Vercel renews these by itself about 30 days ahead, so 14 days left means renewal is stuck.
    const how = `Vercel → Domains → ${host}: check its DNS still points at Vercel (renewal needs it)`;
    await check(`HTTPS certificate ${host}`, async () => expiry(`HTTPS certificate ${host}`, await certEnd(host), 14, how), how);
  }
}

async function domains() {
  for (const d of (env.DOMAINS ?? '').split(',').map((h) => h.trim()).filter(Boolean)) {
    const how = `Renew ${d} at its registrar (and switch on auto-renew there)`;
    await check(`Domain ${d}`, async () => {
      const r = await get(`https://rdap.verisign.com/com/v1/domain/${d}`);
      const exp = r.body?.events?.find((e) => e.eventAction === 'expiration')?.eventDate;
      if (!exp) return add(`Domain ${d}`, 'warn', `no expiry date found (HTTP ${r.status})`, how);
      expiry(`Domain ${d}`, exp, 45, how);
    }, how);
  }
}

// ---- Dates a person keeps (memberships, store rules) ----------------------

function calendar() {
  if (!env.RENEWAL_DATES_FILE) return;
  for (const item of JSON.parse(readFileSync(env.RENEWAL_DATES_FILE, 'utf8'))) {
    if (!item.date) { add(item.what, 'ok', 'date not filled in yet', ''); continue; }
    expiry(item.what, item.date, item.warnDays ?? 30, item.how ?? '');
  }
}

await supabase();
await serviceRole();
await vercel();
await expo();
await google();
await tls();
await domains();
calendar();

const icon = { ok: '✅', warn: '⚠️', fail: '❌' };
const rows = results.map((r) => `| ${icon[r.status]} | ${r.what} | ${r.detail} | ${r.how} |`);
const report = [
  '| | What | State | What to do |',
  '|---|---|---|---|',
  ...rows,
  '',
  'Full steps for each item: [docs/RENEWALS.md](https://github.com/KotaFarm/farm-manager-api/blob/main/docs/RENEWALS.md).',
].join('\n');
writeFileSync(process.argv[2] ?? 'renewals.md', report + '\n');
for (const r of results) console.log(`${r.status.padEnd(4)} ${r.what}: ${r.detail}`);
const needs = results.filter((r) => r.status !== 'ok');
console.log(needs.length ? `\n${needs.length} item(s) need a person.` : '\nNothing needs renewing.');
process.exit(needs.length ? 1 : 0);
