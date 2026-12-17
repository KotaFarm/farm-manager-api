/**
 * One place for problems that need a person: the GitHub issue
 * "Kovana app needs attention" (Gagan, Dec 2026: too many emails from failed
 * runs). Scheduled workflows call this instead of relying on GitHub's
 * failure emails:
 *
 *   node scripts/ci/alert.mjs open <key> <message file>   # add or refresh a problem
 *   node scripts/ci/alert.mjs clear <key>                 # it works again
 *
 * Each problem is one section of the issue, keyed (`uptime`, `backup`,
 * `drive-copy`, `drive-backup`, `renewals`, `supabase-token`…). The owner is emailed only
 * when the issue opens or a *new* key is added (an @-mention); the same
 * problem seen again only updates its section, silently. When the last
 * section is cleared the issue is closed. So one broken thing is one email,
 * however many runs see it.
 *
 * Env: GH_TOKEN (the workflow's token, `issues: write`), GITHUB_REPOSITORY,
 * ALERT_MENTION (default gaganmani90), GITHUB_SERVER_URL / GITHUB_RUN_ID
 * for a link to the run. This repo is public: messages say what is wrong
 * and what to do, never keys, names or data.
 */
import { readFileSync, existsSync } from 'node:fs';

export const TITLE = 'Kovana app needs attention';
const HEAD = (who) =>
  `@${who} the items below need a person. Each workflow adds its item when something breaks and removes it once it works again; ` +
  'this issue closes by itself when the list is empty. You are emailed when an item is new, not each time a run sees it again.\n';

const START = (key) => `<!-- alert:${key} -->`;
const END = (key) => `<!-- /alert:${key} -->`;
const KEY = /^[a-z0-9-]{1,40}$/;

/** The sections of an issue body, in order: [{ key, text }]. */
export function sections(body) {
  const out = [];
  const re = /<!-- alert:([a-z0-9-]+) -->\n([\s\S]*?)\n<!-- \/alert:\1 -->/g;
  for (let m; (m = re.exec(body ?? '')); ) out.push({ key: m[1], text: m[2] });
  return out;
}

/** "Since …" of an existing section, so a problem keeps its first day. */
function since(text) {
  return /_Since (\d{4}-\d{2}-\d{2})/.exec(text)?.[1];
}

export function render(who, list) {
  return HEAD(who) + list.map((s) => `\n${START(s.key)}\n${s.text}\n${END(s.key)}\n`).join('');
}

/** `body` with the sections of `other` it lacks added (a duplicate issue folded in). */
export function merge(body, other, who) {
  const list = sections(body);
  for (const s of sections(other)) if (!list.some((x) => x.key === s.key)) list.push(s);
  return render(who, list);
}

/** The new body after `open` or `clear`; `added` says whether the key is new. */
export function apply(body, who, action, key, message, { today, runUrl }) {
  const list = sections(body);
  const i = list.findIndex((s) => s.key === key);
  if (action === 'clear') {
    if (i < 0) return { list, changed: false, added: false };
    list.splice(i, 1);
    return { list, changed: true, added: false, body: render(who, list) };
  }
  const first = (i >= 0 && since(list[i].text)) || today;
  const text = `### ${key}\n${message.trim()}\n\n_Since ${first}, last seen ${today}${runUrl ? ` ([run](${runUrl}))` : ''}._`;
  if (i >= 0) list[i] = { key, text };
  else list.push({ key, text });
  return { list, changed: true, added: i < 0, body: render(who, list) };
}

async function gh(path, init = {}) {
  const res = await fetch(`https://api.github.com/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${init.method ?? 'GET'} ${path.split('?')[0]}`);
  return res.status === 204 ? null : res.json();
}

async function main([action, key, file]) {
  if (!['open', 'clear'].includes(action) || !KEY.test(key ?? '')) {
    console.error('usage: alert.mjs open <key> <message file> | clear <key>');
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY;
  const who = process.env.ALERT_MENTION || 'gaganmani90';
  if (!process.env.GH_TOKEN || !repo) {
    console.log('::warning::No GH_TOKEN / GITHUB_REPOSITORY: alert not recorded.');
    return;
  }
  const message = action === 'open' ? (file && existsSync(file) ? readFileSync(file, 'utf8') : file || 'Something failed; see the run.') : '';
  const runUrl = process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : undefined;
  const today = new Date().toISOString().slice(0, 10);

  // GitHub's issue list can lag a just-made issue by a few seconds: look twice
  // before making one, and fold any duplicate (two jobs at once) into the oldest.
  const find = async () =>
    (await gh(`repos/${repo}/issues?state=open&per_page=100&sort=created&direction=asc`)).filter(
      (x) => x.title === TITLE && !x.pull_request && x.user?.type === 'Bot',
    );
  let found = await find();
  if (!found.length && action === 'open') {
    await new Promise((r) => setTimeout(r, 5000));
    found = await find();
  }
  const [issue, ...extra] = found;
  let body = issue?.body;
  for (const dup of extra) {
    body = merge(body, dup.body, who);
    await gh(`repos/${repo}/issues/${dup.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `Merged into #${issue.number}.` }) });
    await gh(`repos/${repo}/issues/${dup.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) });
  }
  const next = apply(body, who, action, key, message, { today, runUrl });
  if (!next.changed && body !== issue?.body) next.body = render(who, next.list);
  if (!next.changed && body === issue?.body) return console.log(`${key}: nothing to clear.`);

  if (!issue) {
    const made = await gh(`repos/${repo}/issues`, { method: 'POST', body: JSON.stringify({ title: TITLE, body: next.body }) });
    return console.log(`${key}: opened issue #${made.number}.`);
  }
  if (next.list.length === 0) {
    await gh(`repos/${repo}/issues/${issue.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: `All clear (${today}): the last item, ${key}, works again.` }),
    });
    await gh(`repos/${repo}/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ body: next.body, state: 'closed' }) });
    return console.log(`${key}: cleared; issue #${issue.number} closed.`);
  }
  await gh(`repos/${repo}/issues/${issue.number}`, { method: 'PATCH', body: JSON.stringify({ body: next.body }) });
  if (next.added) {
    // An edit emails nobody; a comment with a mention does, once per new problem.
    await gh(`repos/${repo}/issues/${issue.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: `@${who} new item: **${key}**, see the list above.` }),
    });
  }
  console.log(`${key}: ${action === 'clear' ? 'cleared' : next.added ? 'added' : 'updated'} on issue #${issue.number}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => {
    // Never let the alert itself turn a run red: the run's own result stands.
    console.log(`::warning::Could not update the "${TITLE}" issue: ${e.message}`);
  });
}
