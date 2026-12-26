import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { ActivityView, WorkLogPage } from './types';

/**
 * The owner's Work log (`/work`): every work entry on the farm, newest
 * first (`GET /activities?paged=true`). The first page shows from the saved
 * copy at once, then refreshes; "Show earlier" adds the next page.
 * Pass `autoLoad` false when the screen refreshes on focus itself (or each
 * opening asks twice).
 */
export function useWorkLog(autoLoad = true) {
  const { farm, token } = useOwner();
  const farmId = farm?.id;
  const allowed = farmCan(farm, 'field:read');
  const [first, setFirst] = useSaved<WorkLogPage | null>(farmId && allowed ? `${KEYS.reads}.workLog.${farmId}` : null, null);
  const [more, setMore] = useState<WorkLogPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const refresh = useCallback(async () => {
    if (!farmId || !allowed) return;
    try {
      setFirst(await api.workLog(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [farmId, allowed, token, setFirst]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    if (!autoLoad) return;
    void (async () => {
      await refresh();
    })();
  }, [autoLoad, refresh]);

  const cursor = more ? more.nextCursor : (first?.nextCursor ?? null);

  /** Add the page after what is shown. */
  const showEarlier = useCallback(async () => {
    if (!farmId || !cursor) return;
    setLoadingMore(true);
    try {
      const page = await api.workLog(await token(), farmId, cursor);
      setMore({ data: [...(more?.data ?? []), ...page.data], nextCursor: page.nextCursor });
    } catch (e) {
      setError(readFailure(e).error ?? 'No signal: try again later');
    } finally {
      setLoadingMore(false);
    }
  }, [farmId, cursor, token, more]);

  // An entry on both pages (saved between the two loads) shows once.
  const entries: ActivityView[] | null = first ? dedupe([...first.data, ...(more?.data ?? [])]) : null;
  return { entries, more: !!cursor, error, offline, loadingMore, refresh, showEarlier, allowed };
}

function dedupe(rows: ActivityView[]): ActivityView[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}
