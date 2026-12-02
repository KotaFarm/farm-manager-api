import * as Updates from "expo-updates";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

/**
 * Over-the-air updates on phones (iOS / Android). Expo checks once when the
 * app opens and, with `fallbackToCacheTimeout: 0`, only downloads then: the
 * new version would run from the *next* open, so people saw an old screen
 * after "close and reopen once". Here the app also checks each time it comes
 * back to the screen, and once a new version is downloaded the app shows a
 * "Restart" button (`UpdateBanner`) instead of waiting for another open.
 * The web app updates itself through its service worker (`public/index.html`),
 * so all of this is off there and in development (`updatesOn`).
 */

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

/** "2 Dec 21:26" in the phone's time. */
function when(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

/** Look for a new version each time the app comes back to the screen. Used once, in the root layout. */
export function useUpdateOnForeground() {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void fetchNewVersion();
    });
    return () => sub.remove();
  }, []);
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
