import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { PhotoAlbums, PhotoFeedItem, PhotoLabelChange, PhotoLabels, PhotoQuery, PhotoSearchPage } from './types';

/** Wait this long after the last letter before asking (ms). */
export const TYPING_MS = 300;

const NO_ALBUMS: PhotoAlbums = { crops: [], places: [], months: [], starred: { count: 0, covers: [] } };

const isEmpty = (q: PhotoQuery) => !Object.values(q).some(Boolean);

/**
 * Photos of any age that match (Field → Photos → search or an album). An
 * album or typed search opened before shows from the phone at once, with no
 * signal too. `more()` adds the next page. An empty query asks nothing.
 */
export function usePhotoSearch(query: PhotoQuery) {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:read') ? farm.id : null;
  const { cropId = '', zoneId = '', month = '', starred = false } = query;
  const typed = (query.q ?? '').trim().toLowerCase();
  // What is asked: the words once typing stops, everything else at once.
  const [q, setQ] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed), typed ? TYPING_MS : 0);
    return () => clearTimeout(timer);
  }, [typed]);

  const on = !!farmId && !isEmpty({ q, cropId, zoneId, month, starred });
  const id = [q, cropId, zoneId, month, starred ? 'star' : ''].join('|');
  const [first, setFirst] = useSaved<PhotoSearchPage | null>(on ? `${KEYS.reads}.photoSearch.${farmId}.${id}` : null, null);
  const [rest, setRest] = useState<{ after: PhotoSearchPage; items: PhotoFeedItem[]; next: string | null } | null>(null);
  const [failed, setFailed] = useState<{ id: string; error: string | null; offline: boolean } | null>(null);
  const loadingMore = useRef(false);

  const ask = useCallback(
    async (cursor?: string) =>
      api.photoSearch(await token(), farmId as string, { q, cropId, zoneId, month, starred, cursor }),
    [token, farmId, q, cropId, zoneId, month, starred],
  );

  const refresh = useCallback(async () => {
    if (!on) return;
    try {
      setFirst(await ask());
      setFailed(null);
    } catch (e) {
      setFailed({ id, ...readFailure(e) });
    }
  }, [on, ask, id, setFirst]);
  useEffect(() => {
    void (async () => {
      await refresh();
    })();
  }, [refresh]);

  const pages = first && rest?.after === first ? rest : null;
  const next = pages ? pages.next : (first?.nextCursor ?? null);
  const more = useCallback(async () => {
    if (!first || !next || loadingMore.current) return;
    loadingMore.current = true;
    try {
      const page = await ask(next);
      setRest({ after: first, items: [...(pages?.items ?? []), ...page.items], next: page.nextCursor });
    } catch {
      // Scrolling on tries again; what is shown stays.
    } finally {
      loadingMore.current = false;
    }
  }, [first, next, pages, ask]);

  const failure = on && failed?.id === id ? failed : null;
  const offline = !!failure?.offline;
  useRetryWhileOffline(offline, refresh);

  return {
    /** Null until the answer (or the saved copy) is there; the old results never show under new words. */
    items: on && first && q === typed ? [...first.items, ...(pages?.items ?? [])] : null,
    total: first?.total ?? 0,
    error: failure?.error ?? null,
    offline,
    refresh,
    more,
  };
}

/** Crops, places and months with photos, and the starred ones; the saved copy first. */
export function usePhotoAlbums() {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:read') ? farm.id : null;
  const [albums, setAlbums] = useSaved<PhotoAlbums | null>(farmId ? `${KEYS.reads}.photoAlbums.${farmId}` : null, null);
  const refresh = useCallback(async () => {
    if (!farmId) return;
    try {
      setAlbums(await api.photoAlbums(await token(), farmId));
    } catch {
      // The photo list below says when there is no signal; the saved albums stay.
    }
  }, [farmId, token, setAlbums]);
  return { albums: albums ?? NO_ALBUMS, refresh };
}

/**
 * Stars and fixed labels: they show at once, and go back with a message
 * when the server can't be reached or refuses.
 */
export function usePhotoLabels(onSaved: () => unknown) {
  const { farm, token } = useOwner();
  const [edits, setEdits] = useState<Record<string, Partial<PhotoLabels>>>({});
  const [error, setError] = useState<string | null>(null);

  /** The photo with this phone's latest changes on it. */
  const withEdits = useCallback((p: PhotoFeedItem): PhotoFeedItem => (edits[p.id] ? { ...p, ...edits[p.id] } : p), [edits]);

  const save = async (photo: PhotoFeedItem, change: PhotoLabelChange, shown: Partial<PhotoLabels>) => {
    const before = edits[photo.id];
    setError(null);
    setEdits((e) => ({ ...e, [photo.id]: { ...e[photo.id], ...shown } }));
    try {
      const { crop, cropBy, places, starred } = await api.labelPhoto(await token(), farm?.id as string, photo.id, change);
      setEdits((e) => ({ ...e, [photo.id]: { crop, cropBy, places, starred } }));
      void onSaved();
    } catch (e) {
      setEdits((all) => ({ ...all, [photo.id]: before ?? {} }));
      setError(readFailure(e).error ?? 'No signal: not saved. Try again when online.');
    }
  };
  return { withEdits, save, error, clearError: () => setError(null) };
}
