import { useEffect, useState } from 'react';

/**
 * Where waiting photos live until they are sent (web app). A picked photo
 * is only a `blob:` link that dies when the tab closes, so its bytes are
 * copied into the browser's IndexedDB and the photo is known as
 * `idb:<name>` until it has been uploaded.
 */
const DB = 'farmwork-photos';
const STORE = 'photos';
const PREFIX = 'idb:';

/** Wait for an IndexedDB request. */
function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function open(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return done(req);
}

async function run<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await done(action(db.transaction(STORE, mode).objectStore(STORE)));
  } finally {
    db.close();
  }
}

/**
 * Copy a just-picked photo into the browser's storage; returns `idb:<name>`
 * (a video's name ends in its extension, `idb:<name>.mp4`, so it is known
 * as one). Keeps the old address if that fails.
 */
export async function keepPhoto(uri: string, name: string, ext = 'jpg'): Promise<string> {
  const key = ext === 'jpg' ? name : `${name}.${ext}`;
  try {
    const blob = await (await fetch(uri)).blob();
    await run('readwrite', (s) => s.put(blob, key));
    return PREFIX + key;
  } catch {
    return uri;
  }
}

/** The photo's bytes. Throws if the browser no longer has it. */
export async function readPhoto(uri: string): Promise<Blob> {
  if (!uri.startsWith(PREFIX)) return (await fetch(uri)).blob();
  const blob = await run<Blob | undefined>('readonly', (s) => s.get(uri.slice(PREFIX.length)));
  if (!blob) throw new Error('Photo is gone');
  return blob;
}

/** How big a kept file is, in bytes (0 when unknown). */
export async function fileBytes(uri: string): Promise<number> {
  try {
    return (await readPhoto(uri)).size;
  } catch {
    return 0;
  }
}

/** Delete a kept photo once it has been sent (never throws). */
export async function forgetPhoto(uri: string): Promise<void> {
  if (!uri.startsWith(PREFIX)) return;
  try {
    await run('readwrite', (s) => s.delete(uri.slice(PREFIX.length)));
  } catch {
    // Nothing to clean up.
  }
}

/** An address an <Image> can show: kept photos get a short-lived blob: link. */
export function useShownUri(uri: string): string | undefined {
  const kept = uri.startsWith(PREFIX);
  const [loaded, setLoaded] = useState<{ uri: string; link?: string } | null>(null);
  useEffect(() => {
    if (!kept) return;
    let link: string | undefined;
    let live = true;
    readPhoto(uri)
      .then((blob) => {
        link = URL.createObjectURL(blob);
        if (live) setLoaded({ uri, link });
        else URL.revokeObjectURL(link);
      })
      .catch(() => {
        if (live) setLoaded({ uri });
      });
    return () => {
      live = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [uri, kept]);
  if (!kept) return uri;
  return loaded?.uri === uri ? loaded.link : undefined;
}
