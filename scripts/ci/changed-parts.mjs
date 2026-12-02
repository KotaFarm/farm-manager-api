/**
 * Says which Vercel projects a change touches, so deploys and previews skip
 * the part that didn't change (Vercel's free plan allows 100 uploads a day).
 *
 *   node scripts/ci/changed-parts.mjs <from sha> <to sha>
 *
 * Writes api=true|false and app=true|false to $GITHUB_OUTPUT (and prints
 * them). With no <from>, or if the diff can't be made, both are true.
 * A change to the deploy workflows or their scripts counts for both.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export function parts(files) {
  const both = files.some((f) => /^\.github\/workflows\/(deploy|deploy-env|preview)\.yml$|^scripts\/ci\/(vercel-|smoke|live-deployment|changed-parts)/.test(f));
  const api = both || files.some((f) => /^(src|prisma)\/|^package(-lock)?\.json$|^vercel\.json$|^tsconfig.*\.json$|^nest-cli\.json$/.test(f));
  const app = both || files.some((f) => f.startsWith('worker-app/') && !f.startsWith('worker-app/test/') && !f.endsWith('.md'));
  return { api, app };
}

function changedFiles(from, to) {
  if (!from || /^0+$/.test(from)) return null;
  try {
    return execFileSync('git', ['diff', '--name-only', `${from}...${to}`], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

const [from, to = 'HEAD'] = process.argv.slice(2);
const files = changedFiles(from, to);
const out = files ? parts(files) : { api: true, app: true };
const lines = `api=${out.api}\napp=${out.app}\n`;
process.stdout.write(lines);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
