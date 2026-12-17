/**
 * Sends one test message to each Sentry DSN given, to show that the project
 * receives events. Run by the "Tools (run by hand)" workflow, tool sentry-check.
 *
 *   node scripts/ci/sentry-check.mjs <dsn> [<dsn> …]
 *
 * Prints yes/no per project number only.
 */
import { randomUUID } from 'node:crypto';

let failed = false;
for (const dsn of process.argv.slice(2).filter(Boolean)) {
  const u = new URL(dsn);
  const project = u.pathname.replace(/^\//, '');
  const eventId = randomUUID().replace(/-/g, '');
  const sentAt = new Date().toISOString();
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    level: 'info',
    platform: 'node',
    environment: 'production',
    message: { formatted: 'Sentry check from GitHub Actions: error reporting is connected' },
  };
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: sentAt, dsn }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n');
  const res = await fetch(`${u.protocol}//${u.host}/api/${project}/envelope/?sentry_key=${u.username}&sentry_version=7`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-sentry-envelope' },
    body: envelope,
  });
  console.log(`Sentry project ${project}: test event accepted: ${res.ok ? 'yes' : `no (HTTP ${res.status})`}`);
  if (!res.ok) failed = true;
}
process.exit(failed ? 1 : 0);
