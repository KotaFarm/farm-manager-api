import { AppState } from 'react-native';

/** How often an open screen fetches its data again (answers that haven't changed are a body-less 304). */
export const LIVE_REFRESH_MS = 5 * 60_000;

/**
 * Keeps a screen's data current while the app is open (Gagan, Dec 2026:
 * "does it also sync the data with the UI?"): runs `refresh` each time the
 * app comes back to the screen and every `LIVE_REFRESH_MS` while it is on
 * screen, never in the background. Returns the stop function, so it fits a
 * `useEffect` / `useFocusEffect` cleanup.
 */
export function whileOpen(refresh: () => unknown, ms = LIVE_REFRESH_MS): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void refresh();
  });
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') void refresh();
  }, ms);
  return () => {
    sub.remove();
    clearInterval(timer);
  };
}
