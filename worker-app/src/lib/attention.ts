import { useCallback, useEffect, useState } from 'react';
import { KEYS, load, save } from './storage';

/** One line of the owner's "Needs attention": what it is and how many. */
export type AttentionCount = { key: string; count: number };

/** What was showing when the owner closed the section: count per key. */
type Seen = Record<string, number>;

/**
 * The owner can close "Needs attention" with its X (it was distracting).
 * It stays closed on this phone, per farm, until something new needs
 * attention: a kind of item that wasn't there when it was closed, or a
 * bigger count than then. While closed, a count that drops is remembered
 * lower, so 3 trees due → 2 → 3 shows it again. A kind that disappears is
 * kept (some counts load a moment after the screen opens, so a missing
 * kind can't be told from one not loaded yet).
 */
export function useAttentionDismissal(farmId: string | undefined, items: AttentionCount[]) {
  const key = `${KEYS.attentionSeen}.${farmId}`;
  // `seen` is for `from`; another key means it's still loading: stay hidden,
  // so a closed section doesn't flash on open.
  const [state, setState] = useState<{ from: string; seen: Seen | null } | null>(null);
  useEffect(() => {
    let live = true;
    void load<Seen>(key).then((seen) => {
      if (live) setState({ from: key, seen });
    });
    return () => {
      live = false;
    };
  }, [key]);

  const seen = state?.from === key ? state.seen : undefined;
  const hidden = seen === undefined || (!!seen && items.length > 0 && items.every((i) => i.count <= (seen[i.key] ?? 0)));
  const lower = !!seen && hidden && items.some((i) => i.count < seen[i.key]);
  useEffect(() => {
    if (!lower) return;
    const next = { ...seen };
    for (const i of items) next[i.key] = Math.min(next[i.key], i.count);
    void save(key, next).then(() => setState({ from: key, seen: next }));
  }, [lower, seen, items, key]);

  const dismiss = useCallback(() => {
    const next = Object.fromEntries(items.map((i) => [i.key, i.count]));
    setState({ from: key, seen: next });
    void save(key, next);
  }, [items, key]);

  return { hidden, dismiss };
}
