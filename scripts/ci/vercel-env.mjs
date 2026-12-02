/**
 * Sets one environment variable on the Vercel project found by
 * vercel-project.mjs (VERCEL_PROJECT_ID / VERCEL_ORG_ID), for Production and
 * Preview, so the next `vercel pull` + `vercel build` picks it up. Used for
 * public settings such as the Sentry DSNs, so nobody has to type them into
 * Vercel by hand. Does nothing when the value is empty.
 *
 *   VERCEL_TOKEN=… node scripts/ci/vercel-env.mjs <NAME> <value>
 *
 * Prints the name and yes/no only.
 */
const [name, value] = process.argv.slice(2);
const { VERCEL_TOKEN: token, VERCEL_PROJECT_ID: project, VERCEL_ORG_ID: org } = process.env;
if (!name) {
  console.error('Usage: vercel-env.mjs <NAME> <value>');
  process.exit(2);
}
if (!value) {
  console.log(`${name}: no value, left as it is`);
  process.exit(0);
}
if (!token || !project) {
  console.error('::error::VERCEL_TOKEN and VERCEL_PROJECT_ID are needed (run vercel-project.mjs first).');
  process.exit(1);
}
const team = org ? `&teamId=${encodeURIComponent(org)}` : '';
const res = await fetch(`https://api.vercel.com/v10/projects/${encodeURIComponent(project)}/env?upsert=true${team}`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ key: name, value, type: 'encrypted', target: ['production', 'preview'] }),
});
if (!res.ok) {
  const body = await res.json().catch(() => ({}));
  console.error(`::error::Couldn't set ${name} on Vercel (HTTP ${res.status}${body?.error?.code ? ` ${body.error.code}` : ''}).`);
  process.exit(1);
}
console.log(`${name}: set on Vercel: yes`);
