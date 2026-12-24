/**
 * Decides which phone builds the "Phone apps" workflow (expo.yml) may start.
 * Each store build costs credit on Expo; an over-the-air update doesn't. So:
 *
 *  1. A build starts only when no good build has this commit's native part
 *     (the runtime, i.e. the fingerprint) for that platform and profile.
 *     Everything else reaches phones as an update. The by-hand boxes force
 *     one anyway.
 *  2. After FAILED_TRIES failed builds of the same native part it stops
 *     trying: fix the cause, then start one by hand.
 *  3. Nothing starts, by hand or not, if it would take the month past
 *     MONTH_UNITS. Units follow Expo's public price list: Android 1,
 *     iPhone 2, a large worker double. Every app on the Expo account counts,
 *     failed builds too. If the usage can't be read, nothing starts.
 *
 *   cd worker-app && node ../scripts/ci/phone-builds.mjs
 *
 * Env: EXPO_TOKEN, FORCE_IOS / FORCE_ANDROID / FORCE_PLAY ("true" = the
 * by-hand boxes), ANDROID_AUTO ("true" = Android builds start by themselves
 * too), PLAY_AUTO ("false" = no automatic Google Play build),
 * BUILD_UNITS (repo variable, wins over MONTH_UNITS).
 * Writes ios, native (Android install file) and play = true|false to
 * $GITHUB_OUTPUT. The repo is public, so the log never shows usage numbers.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const ACCOUNT = 'gaganmani90';
/** Leaves room below the month's credit for builds started elsewhere (a laptop, another app). */
export const MONTH_UNITS = 36;
export const FAILED_TRIES = 2;

/** In order of who gets the room that is left. */
export const TARGETS = [
  { output: 'ios', name: 'iPhone (TestFlight)', platform: 'ios', profile: 'production' },
  { output: 'play', name: 'Google Play', platform: 'android', profile: 'production' },
  { output: 'native', name: 'Android install file', platform: 'android', profile: 'preview' },
];

const DEAD = ['ERRORED', 'CANCELED', 'PENDING_CANCEL'];
const COUNTED = ['FINISHED', 'ERRORED']; // what Expo's usage report counts

export function units(platform, size = 'medium') {
  return (platform.toLowerCase() === 'ios' ? 2 : 1) * (size === 'large' ? 2 : 1);
}

/** Targets that may build without a by-hand box. Android waits for ANDROID_AUTO: it has no users yet. */
export function startsItself(target, env) {
  if (target.platform === 'android' && env.ANDROID_AUTO !== 'true') return false;
  return target.output !== 'play' || env.PLAY_AUTO !== 'false';
}

/** Does this native part need a build, given its builds so far? */
export function needsBuild(builds) {
  if (builds.some((b) => !DEAD.includes(b.status))) return 'no';
  return builds.filter((b) => b.status === 'ERRORED').length >= FAILED_TRIES ? 'gave-up' : 'yes';
}

/**
 * Units used this billing period: the account's finished and failed builds,
 * plus this app's builds Expo doesn't count yet (waiting, running) or may
 * charge for (cancelled halfway). Never less than this app's own builds, in
 * case the usage report runs late.
 */
export function unitsUsed(usage, builds, size) {
  const start = Date.parse(usage?.account?.billingPeriod?.start);
  const counts = usage?.builds?.byPlatformAndSize;
  if (Number.isNaN(start) || !Array.isArray(counts)) throw new Error('usage report not understood');
  const sum = (list) => list.reduce((n, b) => n + units(b.platform, size(b)), 0);
  const own = builds.filter((b) => Date.parse(b.createdAt) >= start);
  const account = counts.reduce((n, c) => n + c.count * units(c.platform, c.resourceClass), 0);
  return Math.max(account + sum(own.filter((b) => !COUNTED.includes(b.status))), sum(own));
}

/** The wanted targets that still fit, in order. */
export function thatFit(wanted, used, limit, size) {
  let left = limit - used;
  return wanted.filter((t) => {
    const cost = units(t.platform, size(t));
    if (cost > left) return false;
    left -= cost;
    return true;
  });
}

function main() {
  const eas = (...args) =>
    JSON.parse(
      execFileSync('npx', ['eas-cli@latest', ...args, '--json', '--non-interactive'], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'], // its messages can name usage
      }),
    );
  const profiles = JSON.parse(readFileSync('eas.json', 'utf8')).build;
  const size = (b) => {
    const p = profiles[b.buildProfile ?? b.profile] ?? {};
    return (p[b.platform.toLowerCase()]?.resourceClass ?? p.resourceClass ?? '').includes('large') ? 'large' : 'medium';
  };
  const forced = { ios: process.env.FORCE_IOS, play: process.env.FORCE_PLAY, native: process.env.FORCE_ANDROID };
  const warn = (text) => console.log(`::warning::${text}`);

  const runtimes = {};
  const wanted = TARGETS.filter((t) => {
    if (forced[t.output] === 'true') return true;
    if (!startsItself(t, process.env)) return false;
    runtimes[t.platform] ??= eas('fingerprint:generate', '--platform', t.platform).hash;
    if (!runtimes[t.platform]) throw new Error(`no ${t.platform} fingerprint`);
    const answer = needsBuild(
      eas('build:list', '--platform', t.platform, '--build-profile', t.profile, '--runtime-version', runtimes[t.platform], '--limit', '50'),
    );
    if (answer === 'no') console.log(`${t.name}: has a build with this native part, the update is enough`);
    if (answer === 'gave-up') warn(`${t.name}: the last builds of this native part failed, so no more start by themselves. Fix the cause, then use Run workflow.`);
    return answer === 'yes';
  });

  let start = [];
  if (wanted.length) {
    try {
      const builds = eas('build:list', '--limit', '50');
      const limit = Number(process.env.BUILD_UNITS || MONTH_UNITS);
      if (!(limit >= 0)) throw new Error('BUILD_UNITS is not a number');
      start = thatFit(wanted, unitsUsed(eas('account:usage', ACCOUNT), builds, size), limit, size);
      for (const t of wanted.filter((w) => !start.includes(w))) {
        warn(`${t.name}: not built, it would go past this month's build limit. The first run after the month resets starts it.`);
      }
    } catch (err) {
      warn(`No build started: this month's use couldn't be read (${err.status ? `eas exited ${err.status}` : err.message}).`);
    }
  }
  for (const t of start) console.log(`${t.name}: build`);
  const out = TARGETS.map((t) => `${t.output}=${start.includes(t)}\n`).join('');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  else console.log(out);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (err) {
    // No outputs written means no builds; the over-the-air update still goes.
    console.log(`::warning::No build started: Expo couldn't be asked (${err.status ? `eas exited ${err.status}` : err.message.split('\n')[0]}).`);
  }
}
