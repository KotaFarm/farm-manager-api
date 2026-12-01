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
  const [value, setValue] = useState<T>(initial);
  const fresh = useRef<string | null>(null);

  useEffect(() => {
    if (!key) return;
    let live = true;
    void load<T>(key).then((saved) => {
      if (live && saved !== null && fresh.current !== key) setValue(saved);
    });
    return () => {
      live = false;
    };
  }, [key]);

  const set = useCallback(
    (next: T) => {
      fresh.current = key;
      setValue(next);
      if (key) void save(key, next);
    },
    [key],
  );
  return [value, set];
}
