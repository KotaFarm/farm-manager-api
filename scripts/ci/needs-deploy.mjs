/**
 * Decides whether one Vercel project needs a new production deploy, so a
 * push that doesn't touch it doesn't use up Vercel Hobby's 100 deployments
 * a day. Compares this commit with the commit the live address is serving
 * (meta.gitSha, which the deploy workflow sets on every upload, or
 * meta.githubCommitSha from Vercel's old Git deploys), and the settings
 * fingerprint (meta.settings) with the current one.
 *
 *   node scripts/ci/needs-deploy.mjs <live url> <api|app>
 *
 * Env: VERCEL_TOKEN, VERCEL_ORG_ID (from vercel-project.mjs), SETTINGS
 * (values baked into the build, e.g. the Sentry DSN), FORCE=true to always
 * deploy, CODE_ONLY=true to compare files only (the phone-update gate
 * uses this to ask "is the live API up to date?"). Writes run=true|false and settings=<fingerprint> to
 * $GITHUB_OUTPUT. When in doubt (no live deployment, unknown commit, any
 * error) it says deploy.
 *
 * Parts: app = worker-app/**; api = everything else except Markdown files.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const [liveUrl, part] = process.argv.slice(2);
if (!liveUrl || !['api', 'app'].includes(part)) {
  console.error('Usage: needs-deploy.mjs <live url> <api|app>');
  process.exit(2);
}
const settings = createHash('sha256').update(process.env.SETTINGS ?? '').digest('hex').slice(0, 12);

function done(run, why) {
  console.log(`${part}: ${run ? 'deploy' : 'no deploy needed'} (${why})`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${run}\nsettings=${settings}\n`);
  process.exit(0);
}

if (process.env.FORCE === 'true') done(true, 'run by hand');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const inPart = (f) => (part === 'app' ? f.startsWith('worker-app/') : !f.startsWith('worker-app/') && !f.endsWith('.md'));

try {
  const org = process.env.VERCEL_ORG_ID ?? '';
  const team = org ? `?teamId=${encodeURIComponent(org)}` : '';
  const res = await fetch(`https://api.vercel.com/v13/deployments/${encodeURIComponent(new URL(liveUrl).host)}${team}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` },
  });
  if (!res.ok) done(true, `live deployment not found, HTTP ${res.status}`);
  const meta = (await res.json()).meta ?? {};
  const liveSha = meta.gitSha || meta.githubCommitSha;
  if (!liveSha || !/^[0-9a-f]{7,40}$/.test(liveSha)) done(true, 'live version has no commit');
  if (meta.gitSha && process.env.CODE_ONLY !== 'true' && meta.settings !== settings) done(true, 'settings changed');
  try {
    git('cat-file', '-e', `${liveSha}^{commit}`);
  } catch {
    git('fetch', '--quiet', '--depth=1', 'origin', liveSha);
  }
  const changed = git('diff', '--name-only', liveSha, 'HEAD').split('\n').filter(Boolean).filter(inPart);
  if (changed.length) done(true, `${changed.length} file(s) changed since the live version ${liveSha.slice(0, 7)}`);
  done(false, `nothing changed since the live version ${liveSha.slice(0, 7)}`);
} catch (err) {
  done(true, `couldn't compare: ${err.message.split('\n')[0]}`);
}
