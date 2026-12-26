import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { todayISO } from './draft';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { PhotoFeed, PhotoFeedItem, PhotoFeedKind } from './types';

const DAY = 86_400_000;
const iso = (t: number) => todayISO(new Date(t));

/**
 * The owner's Latest photos. The last 30 days show from the saved copy at
 * once, then refresh; "Show older" adds the 30 days before. `kind` narrows
 * it to work, harvests, plantings or tree checks. Pass `autoLoad` false when
 * the screen refreshes on focus itself (or each opening asks twice).
 */
export function usePhotoFeed(kind: PhotoFeedKind | null = null, autoLoad = true) {
  const { farm, token } = useOwner();
  const farmId = farm?.id;
  const allowed = farmCan(farm, 'field:read');
  const [latest, setLatest] = useSaved<PhotoFeed | null>(farmId && allowed ? `${KEYS.reads}.photoFeed.${farmId}.${kind ?? 'all'}` : null, null);
  const [older, setOlder] = useState<{ kind: PhotoFeedKind | null; items: PhotoFeedItem[]; from: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const refresh = useCallback(async () => {
    if (!farmId || !allowed) return;
    try {
      setLatest(await api.photoFeed(await token(), farmId, kind ? { kind } : {}));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [farmId, allowed, kind, token, setLatest]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    if (!autoLoad) return;
    void (async () => {
      await refresh();
    })();
  }, [autoLoad, refresh]);

  const mine = older?.kind === kind ? older : null;
  const from = mine?.from ?? latest?.from;

  /** Load the 30 days before what is shown. */
  const showOlder = useCallback(async () => {
    if (!farmId || !from) return;
    setLoadingOlder(true);
    try {
      const to = iso(Date.parse(from) - DAY);
      const page = await api.photoFeed(await token(), farmId, { to, from: iso(Date.parse(to) - 29 * DAY), ...(kind ? { kind } : {}) });
      setOlder({ kind, from: page.from, items: [...(mine?.items ?? []), ...page.items] });
    } catch (e) {
      setError(readFailure(e).error ?? 'No signal: try again later');
    } finally {
      setLoadingOlder(false);
    }
  }, [farmId, from, kind, token, mine]);

  return {
    items: latest ? [...latest.items, ...(mine?.items ?? [])] : null,
    /** The first day shown. */
    from: from ?? null,
    error,
    offline,
    loadingOlder,
    refresh,
    showOlder,
  };
}
