/**
 * Prints the id of the Vercel deployment currently serving a live address,
 * so the pipeline can roll back to it. Prints nothing (and still exits 0)
 * when there isn't one yet, e.g. on the very first deploy.
 *
 *   VERCEL_TOKEN=… VERCEL_ORG_ID=… node scripts/ci/live-deployment.mjs <url>
 */
const host = new URL(process.argv[2]).host;
const org = process.env.VERCEL_ORG_ID ?? '';
const team = org.startsWith('team_') ? `?teamId=${encodeURIComponent(org)}` : '';

try {
  const res = await fetch(`https://api.vercel.com/v13/deployments/${encodeURIComponent(host)}${team}`, {
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN}` },
  });
  if (res.ok) console.log((await res.json()).id ?? '');
  else console.error(`No live deployment found for ${host} (HTTP ${res.status})`);
} catch (err) {
  console.error(`Could not look up ${host}: ${err.message}`);
}
