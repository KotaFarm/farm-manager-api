import { useSegments } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { api } from '../lib/api';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';
import { USAGE_FLUSH_MS, flushUsage, openScreen, pauseScreen, resumeScreen, routeName, setUsageWho } from '../lib/usage';

/**
 * Notes which screens the signed-in person opens and for how long (lib/usage.ts),
 * and sends what waits every minute and when the app goes to the background.
 * An owner's events go with their Google sign-in to their farm; a worker's
 * with their login. Nothing is kept while nobody is signed in.
 */
export function UsageTracker() {
  const route = routeName(useSegments());
  const owner = useOwner();
  const { token } = owner;
  const { session } = useSession();
  const farmId = owner.farm?.id;
  const workerToken = session?.token;
  // A "View as" preview is the Owner looking, not the role or worker using the app: nothing is noted.
  const who = owner.viewAs ? null : farmId ? `owner:${farmId}` : session ? `worker:${session.worker.id}` : null;

  useEffect(() => {
    setUsageWho(who);
    if (who) openScreen(route);
  }, [who, route]);

  useEffect(() => {
    if (!who) return;
    const flush = () =>
      void flushUsage(who, async (batch) =>
        farmId ? api.sendUsage(await token(), batch, farmId) : api.sendUsage(workerToken as string, batch),
      ).catch(() => undefined); // no signal: tried again later
    flush();
    const timer = setInterval(flush, USAGE_FLUSH_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') return resumeScreen();
      pauseScreen();
      flush();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [who, farmId, workerToken, token]);

  return null;
}
