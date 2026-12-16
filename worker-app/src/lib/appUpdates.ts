import * as Updates from "expo-updates";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { farmClock } from "./farmTime";

/**
 * Over-the-air updates on phones (iOS / Android). Expo checks once when the
 * app opens and, with `fallbackToCacheTimeout: 0`, only downloads then (an
 * opening never waits on a slow network): on its own a new version would run
 * from the *next* open. So the app looks for new versions in the background
 * (`useBackgroundUpdates`): each time it comes back to the screen and every
 * `CHECK_EVERY_MS` while it is open. A downloaded version starts by itself
 * only at a moment nobody is in the middle of something:
 * - it finished downloading in the first `FRESH_MS` after the app opened, or
 *   after it came back from `AWAY_MS` or more away (the screen has only just
 *   appeared, so this looks like a slightly longer opening);
 * - the app comes back after `AWAY_MS` or more away with one waiting.
 * Otherwise `UpdateBanner` offers "Restart", and the next opening runs it.
 * Entries waiting to be sent are kept on the phone (outbox) and carry a
 * `clientId`, so a restart never loses or doubles one.
 * The web app updates itself through its service worker (`public/index.html`),
 * so all of this is off there and in development (`updatesOn`).
 */

/** How often an open app looks for a new version. */
export const CHECK_EVERY_MS = 30 * 60_000;
/** Away from the app this long = whatever was on screen is finished; a waiting version may start. */
export const AWAY_MS = 15 * 60_000;
/** A version that lands this soon after the app (re)appears starts at once. */
export const FRESH_MS = 10_000;

/** Over-the-air updates apply: a phone build (not the web app, not development). */
export function updatesOn(): boolean {
  return Platform.OS !== "web" && Updates.isEnabled;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2 Dec 21:26" on the farm's clock (India), like every time in the app. */
function when(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const c = farmClock(d);
  return `${c.day} ${MONTHS[c.month - 1]} ${pad(c.hour)}:${pad(c.minute)}`;
}

/** Which copy of the app this is, in one line for More, e.g. "Update 2 Dec 21:26 · 01a238a6 · production". */
export function versionLine(
  running: Pick<
    Updates.CurrentlyRunningInfo,
    "isEmbeddedLaunch" | "updateId" | "createdAt" | "channel"
  >,
): string {
  if (Platform.OS === "web") return "Web app · updates itself when opened";
  if (!Updates.isEnabled) return "Development build";
  const what =
    running.isEmbeddedLaunch || !running.updateId
      ? "Installed version"
      : `Update ${running.createdAt ? when(running.createdAt) : ""}`.trim();
  const id = running.updateId ? running.updateId.slice(0, 8) : null;
  return [what, id, running.channel].filter(Boolean).join(" · ");
}

/** Look for a newer version and download it. Errors (no signal) are quiet: the next look tries again. */
export async function fetchNewVersion(): Promise<boolean> {
  if (!updatesOn()) return false;
  try {
    const found = await Updates.checkForUpdateAsync();
    if (!found.isAvailable) return false;
    await Updates.fetchUpdateAsync();
    return true;
  } catch {
    return false;
  }
}

/** Start the downloaded version now. */
export function restartApp(): Promise<void> {
  return Updates.reloadAsync();
}

/**
 * Keeps phones on the newest version without anyone closing the app (see
 * the top of this file for when a downloaded version starts by itself).
 * Used once, in the root layout.
 */
export function useBackgroundUpdates() {
  const { isUpdatePending } = Updates.useUpdates();
  const pending = useRef(false);
  /** When the current "nothing started yet" moment began: app opened, or back after a long time away. */
  const freshSince = useRef<number | null>(null);
  const awaySince = useRef<number | null>(null);
  const restarting = useRef(false);

  const apply = useCallback(() => {
    if (restarting.current) return;
    restarting.current = true;
    restartApp().catch(() => {
      restarting.current = false;
    });
  }, []);

  useEffect(() => {
    freshSince.current ??= Date.now();
    pending.current = updatesOn() && isUpdatePending;
    if (pending.current && Date.now() - freshSince.current <= FRESH_MS) apply();
  }, [isUpdatePending, apply]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        awaySince.current ??= Date.now();
        return;
      }
      if (state !== "active") return;
      const away = awaySince.current;
      awaySince.current = null;
      if (away !== null && Date.now() - away >= AWAY_MS) {
        if (pending.current) return apply();
        freshSince.current = Date.now();
      }
      void fetchNewVersion();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void fetchNewVersion();
    }, CHECK_EVERY_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [apply]);
}

/**
 * The app's update state: what is running (`line`), whether a downloaded
 * version is waiting for a restart (`ready`), and `check()` for More's
 * "Check for updates" (`latest` once it found nothing newer).
 */
export function useAppUpdates() {
  const { currentlyRunning, isUpdatePending } = Updates.useUpdates();
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setLatest(!(await fetchNewVersion()));
    setChecking(false);
  }, []);

  return {
    line: versionLine(currentlyRunning),
    ready: updatesOn() && isUpdatePending,
    checking,
    latest,
    check,
  };
}
