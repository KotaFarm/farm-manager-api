import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { newClientId } from '../device';
import { useOwner } from '../owner';
import { waitsForParent, type Change } from './ops';
import { canSeePlantings, canSeeSales, recordsAccess } from './access';
import { recordsStore } from './store';
import { previewing } from '../preview';

/** Wait this long (ms) before trying again after a failed send: 3 s, 10 s, 30 s, then every minute. */
export const RETRY_MS = [3_000, 10_000, 30_000, 60_000];

/**
 * The owner's sales, customers, plantings and trees for the signed-in farm.
 * Shows the phone's copy at once, sends changes in the background and
 * keeps trying while there's no signal.
 */
export function useRecords() {
  const owner = useOwner();
  // An Admin (office) sees no sales or field records: nothing to load or send.
  const farmId = owner.farm && (canSeeSales(owner.farm) || canSeePlantings(owner.farm)) ? owner.farm.id : '';
  const store = recordsStore(farmId);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const attempts = useRef(0);
  const { token } = owner;

  useEffect(() => {
    if (!farmId) return;
    store.setToken(token);
    void store.sync();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void store.sync();
    });
    return () => sub.remove();
  }, [farmId, store, token]);

  // Changes still waiting (not refused, not waiting on another): keep trying.
  const sendable = state.ops.filter((o) => !o.stuck && !waitsForParent(o)).length;
  useEffect(() => {
    // A "View as" preview sends nothing, so it doesn't keep trying either.
    if (!farmId || !state.ready || state.syncing || sendable === 0 || previewing()) {
      if (sendable === 0) attempts.current = 0;
      return;
    }
    const delay = state.online && !state.lastError ? 0 : RETRY_MS[Math.min(attempts.current, RETRY_MS.length - 1)];
    const timer = setTimeout(() => {
      attempts.current += 1;
      void store.sync();
    }, delay);
    return () => clearTimeout(timer);
  }, [farmId, store, state.ready, state.syncing, state.online, state.lastError, state.runs, sendable]);

  const change = useCallback((c: Change) => store.change(c, owner.name), [store, owner.name]);
  const discard = useCallback((key: string) => store.discard(key), [store]);
  const refresh = useCallback(() => store.sync(true), [store]);

  return {
    ...state,
    /** What this person may change (from their farm permissions). */
    can: recordsAccess(owner.farm),
    /** Changes the phone will still send by itself. */
    waiting: state.ops.filter((o) => !o.stuck).length,
    change,
    discard,
    refresh,
    newClientId,
    /** The records as they are right now (for Undo, which runs after later changes). */
    latest: store.getState,
  };
}
