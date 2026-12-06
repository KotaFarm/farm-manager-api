import { useCallback, useEffect, useRef, useState } from 'react';
import { load, save } from './storage';

/**
 * State that is also kept on the phone under the key: a screen shows the copy
 * from last time at once (even with no signal) and replaces it when the
 * server answers. `set` updates the screen and the saved copy. Pass a null
 * key while it isn't known who is signed in. A saved copy never replaces an
 * answer that has already arrived.
 */
export function useSaved<T>(key: string | null, initial: T): [T, (next: T) => void] {
  // One value per key: after the key changes (another period, week, farm…)
  // the screen never shows the old key's numbers under the new label, and a
  // late answer for the old key can't overwrite the new one.
  const [values, setValues] = useState<Record<string, T>>({});
  const fresh = useRef<Set<string>>(new Set());
  const slot = key ?? '';

  useEffect(() => {
    if (!key) return;
    let live = true;
    void load<T>(key).then((saved) => {
      if (live && saved !== null && !fresh.current.has(key)) setValues((v) => ({ ...v, [key]: saved }));
    });
    return () => {
      live = false;
    };
  }, [key]);

  const set = useCallback(
    (next: T) => {
      fresh.current.add(slot);
      setValues((v) => ({ ...v, [slot]: next }));
      if (key) void save(key, next);
    },
    [key, slot],
  );
  return [slot in values ? values[slot] : initial, set];
}
