/**
 * Finds a Vercel project for the deploy workflows, so the only setup GitHub
 * needs is the VERCEL_TOKEN secret (no ids to copy on a phone).
 *
 *   VERCEL_TOKEN=… node scripts/ci/vercel-project.mjs <project name or id>
 *
 * Optional env:
 *   VERCEL_ORG_ID_OVERRIDE  team / account id, if the token sees several
 *   VERCEL_BYPASS_SECRET    "Protection Bypass for Automation" secret; when
 *                           unset, the project's own one is used, and made
 *                           if the project has Deployment Protection on
 *
 * Writes VERCEL_ORG_ID, VERCEL_PROJECT_ID and VERCEL_BYPASS to $GITHUB_ENV
 * (the Vercel CLI and scripts/ci/*.mjs read them). Secrets are masked in
 * the log first; the log prints names and yes/no only.
 */
import { appendFileSync } from 'node:fs';

const project = process.argv[2];
const token = process.env.VERCEL_TOKEN;
if (!project) {
  console.error('Usage: vercel-project.mjs <project name or id>');
  process.exit(2);
}
if (!token) {
  console.error('::error::The VERCEL_TOKEN secret is not set (repository → Settings → Secrets and variables → Actions). See DEPLOY.md.');
  process.exit(1);
}

const api = async (path, init = {}) => {
  const res = await fetch(`https://api.vercel.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
};
const q = (teamId) => (teamId ? `?teamId=${encodeURIComponent(teamId)}` : '');

// Which scopes to look in: the one given, else the token's own account and
// every team it can see.
let scopes = [process.env.VERCEL_ORG_ID_OVERRIDE?.trim()].filter(Boolean);
if (!scopes.length) {
  const teams = await api('/v2/teams?limit=100');
  if (teams.status === 401 || teams.status === 403) {
    console.error(`::error::Vercel refused the VERCEL_TOKEN secret (HTTP ${teams.status}). Make a new token and save it again (DEPLOY.md).`);
    process.exit(1);
  }
  scopes = ['', ...(teams.body.teams ?? []).map((t) => t.id)];
}

let found;
for (const scope of scopes) {
  const res = await api(`/v9/projects/${encodeURIComponent(project)}${q(scope)}`);
  if (res.ok && res.body.id) {
    found = { ...res.body, scope };
    break;
  }
}
if (!found) {
  console.error(`::error::No Vercel project "${project}" that this token can reach. Check the token's scope (it must include the account that owns the project).`);
  process.exit(1);
}

const orgId = found.accountId || found.scope;
let bypass = process.env.VERCEL_BYPASS_SECRET?.trim() || '';
const protectedDeploys = Boolean(found.ssoProtection || found.passwordProtection);
if (!bypass) {
  const existing = Object.entries(found.protectionBypass ?? {}).find(([, v]) => v?.scope === 'automation-bypass');
  bypass = existing?.[0] ?? '';
}
if (!bypass && protectedDeploys) {
  // Lets the smoke tests open a new version before it goes live.
  const made = await api(`/v1/projects/${found.id}/protection-bypass${q(orgId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ generate: { note: 'GitHub Actions smoke tests' } }),
  });
  const entry = Object.entries(made.body.protectionBypass ?? {}).find(([, v]) => v?.scope === 'automation-bypass');
  bypass = entry?.[0] ?? '';
  if (!bypass) console.log(`::warning::Couldn't make a deployment protection bypass (HTTP ${made.status}); smoke tests of new versions may get 401.`);
}

if (bypass) console.log(`::add-mask::${bypass}`);
const lines = [`VERCEL_ORG_ID=${orgId}`, `VERCEL_PROJECT_ID=${found.id}`];
if (bypass) lines.push(`VERCEL_BYPASS=${bypass}`);
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, lines.join('\n') + '\n');

console.log(`Vercel project: ${found.name}`);
console.log(`Deployment protection on: ${protectedDeploys ? 'yes' : 'no'}; bypass ready: ${bypass ? 'yes' : 'no'}`);
