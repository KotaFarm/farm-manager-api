import { useEffect, useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';

/**
 * Farm photos kept in the phone's own storage (iPhone / Android), so each is
 * downloaded once and then opens at once, with or without signal (Gagan,
 * Dec 2026: "I want to quickly see and continue to slide the pictures").
 *
 * A signed link changes every week, so the phone's normal image cache lost
 * every photo each Monday; here a photo is known by its path and size, which
 * never change. The files sit in the app's cache folder: not in backups, and
 * the phone may empty it when it runs out of space (they are only copies).
 * The web version is savedPhotos.web.ts.
 */
const FOLDER = 'farm-photos';
/** Most files kept, tiles and full copies together (about 400 MB); past it the oldest go. */
export const MAX_FILES = 3000;
/** How many more than needed are dropped at once, so it isn't done every day. */
export const DROP_EXTRA = 300;
/** Photos fetched ahead at the same time; one being looked at never waits for them. */
const AHEAD_AT_ONCE = 3;
const PART = '.part';

const folder = () => new Directory(Paths.cache, FOLDER);

/** Names of the photos on the phone; read from the folder once per app start. */
let names: Set<string> | null = null;
const running = new Map<string, Promise<string>>();
let ahead: string[] = [];
let aheadRunning = 0;
/** Goes up on sign-out, so a download still under way isn't kept. */
let era = 0;

/** The file name for a sized photo link (path + size, never the expiry or signature); null for any other address. */
export function savedName(url: string): string | null {
  const m = /\/v1\/photos\?p=([^&#]+)&e=\d+&s=[^&#]+&w=(\d+)$/.exec(url);
  return m ? `${m[2]}-${m[1].replace(/%/g, '~')}` : null;
}

function known(): Set<string> {
  if (names) return names;
  names = new Set();
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const files = dir.list().filter((f): f is File => f instanceof File);
    // A download cut short leaves its part file.
    for (const f of files) if (f.name.endsWith(PART)) f.delete();
    let whole = files.filter((f) => !f.name.endsWith(PART));
    if (whole.length > MAX_FILES) {
      const byAge = whole.map((f) => ({ f, at: f.modificationTime ?? 0 })).sort((a, b) => b.at - a.at);
      for (const { f } of byAge.slice(MAX_FILES - DROP_EXTRA)) f.delete();
      whole = byAge.slice(0, MAX_FILES - DROP_EXTRA).map(({ f }) => f);
    }
    names = new Set(whole.map((f) => f.name));
  } catch {
    // The folder can't be read: photos load from the server as before.
  }
  return names;
}

/** The phone's copy of a photo link, or null when it isn't on the phone. */
export function savedUri(url: string): string | null {
  const name = savedName(url);
  return name && known().has(name) ? new File(folder(), name).uri : null;
}

/** Download a photo to the phone now (once, however many ask); answers its file address. */
function download(url: string, name: string): Promise<string> {
  const same = running.get(name);
  if (same) return same;
  ahead = ahead.filter((u) => savedName(u) !== name);
  const started = era;
  const job = (async () => {
    try {
      const have = known();
      // Into a part file first, so a photo cut short never counts as kept.
      const part = await File.downloadFileAsync(url, new File(folder(), name + PART), { idempotent: true });
      if (started !== era) {
        part.delete();
        throw new Error('Signed out');
      }
      const file = new File(folder(), name);
      await part.move(file, { overwrite: true });
      have.add(name);
      return new File(folder(), name).uri;
    } finally {
      running.delete(name);
    }
  })();
  running.set(name, job);
  return job;
}

function nextAhead(): void {
  while (aheadRunning < AHEAD_AT_ONCE && ahead.length) {
    const url = ahead.shift() as string;
    aheadRunning += 1;
    void download(url, savedName(url) as string)
      .catch(() => undefined)
      .finally(() => {
        aheadRunning -= 1;
        nextAhead();
      });
  }
}

/** Fetch these photos ahead, in this order and before any asked for earlier. Ones already here cost nothing. */
export function saveAhead(urls: string[]): void {
  const wanted = urls.filter((u) => {
    const name = savedName(u);
    return name && !known().has(name) && !running.has(name);
  });
  ahead = [...new Set([...wanted, ...ahead])];
  nextAhead();
}

/** Delete every kept photo (sign-out). */
export function forgetSavedPhotos(): void {
  era += 1;
  ahead = [];
  names = null;
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // Only copies: the phone clears them when it needs the space.
  }
}

/**
 * What an `<Image>` should show for a photo address: the phone's copy at
 * once when there is one, else undefined while it downloads. Any other
 * address, and a photo that can't be kept, is shown as it is. Call `failed`
 * when the image can't be drawn: true means a bad copy was dropped and the
 * server's is tried instead.
 */
export function useSavedPhoto(url: string | undefined): { uri: string | undefined; failed: () => boolean } {
  const [got, setGot] = useState<{ url: string; uri: string } | null>(null);
  const name = url ? savedName(url) : null;
  const uri = got && got.url === url ? got.uri : url && name ? (savedUri(url) ?? undefined) : url;
  useEffect(() => {
    if (!url || !name || known().has(name)) return;
    let live = true;
    const show = (shown: string) => {
      if (live) setGot({ url, uri: shown });
    };
    download(url, name).then(show, () => show(url));
    return () => {
      live = false;
    };
  }, [url, name]);
  return {
    uri,
    failed: () => {
      if (!url || !name || uri === url) return false;
      known().delete(name);
      setGot({ url, uri: url });
      return true;
    },
  };
}
