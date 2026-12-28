/** A small stand-in for the phone's cache folder. */
const mockDisk = new Map<string, number | null>();
const mockDir = { exists: false, broken: false };
const mockDownload = jest.fn();
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get name() {
      return this.uri.split('/').pop() as string;
    }
    get modificationTime() {
      return mockDisk.get(this.uri);
    }
    delete() {
      mockDisk.delete(this.uri);
    }
    async move(to: File) {
      mockDisk.delete(this.uri);
      mockDisk.set(to.uri, 1);
      this.uri = to.uri;
    }
    static async downloadFileAsync(url: string, to: File) {
      await mockDownload(url);
      mockDisk.set(to.uri, 1);
      return to;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      if (mockDir.broken) throw new Error('locked');
      return mockDir.exists;
    }
    create() {
      mockDir.exists = true;
    }
    list() {
      return [...[...mockDisk.keys()].map((u) => new File(u)), new Directory(this, 'sub')];
    }
    delete() {
      mockDisk.clear();
      mockDir.exists = false;
    }
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } };
});

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { DROP_EXTRA, MAX_FILES, forgetSavedPhotos, saveAhead, savedName, savedUri, useSavedPhoto } from '../../src/lib/savedPhotos';

const link = (n: number | string, week = 1, w = 400) => `https://api/v1/photos?p=f1%2Fa%2F${n}.jpg&e=${week}&s=sig${week}&w=${w}`;
const onDisk = (n: number | string, w = 400) => `file:///cache/farm-photos/${w}-f1~2Fa~2F${n}.jpg`;
/** Downloads that wait until the test lets them finish. */
function held() {
  const waiting = new Map<string, { ok: () => void; no: () => void }>();
  mockDownload.mockImplementation((url: string) => new Promise<void>((ok, no) => waiting.set(url, { ok, no: () => no(new Error('no signal')) })));
  return waiting;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  mockDir.broken = false;
  forgetSavedPhotos();
  mockDisk.clear();
  mockDownload.mockReset().mockResolvedValue(undefined);
});

test('a photo is known by its path and size, so a new week’s link finds the same copy', () => {
  expect(savedName(link(1, 1))).toBe('400-f1~2Fa~2F1.jpg');
  expect(savedName(link(1, 2))).toBe(savedName(link(1, 1)));
  expect(savedName(link(1, 1, 1280))).not.toBe(savedName(link(1, 1)));
  expect(savedName('https://drive.google.com/x')).toBeNull();
  expect(savedName('file:///waiting-photos/x.jpg')).toBeNull();
  // No size: the original, never kept.
  expect(savedName('https://api/v1/photos?p=f1%2Fa.jpg&e=1&s=x')).toBeNull();
});

test('the first look downloads the photo; the next one, even with next week’s link, shows it from the phone at once', async () => {
  const first = await renderHook(() => useSavedPhoto(link(1)));
  await waitFor(() => expect(first.result.current.uri).toBe(onDisk(1)));
  expect(mockDownload).toHaveBeenCalledTimes(1);
  const later = await renderHook(() => useSavedPhoto(link(1, 2)));
  expect(later.result.current.uri).toBe(onDisk(1));
  expect(savedUri(link(1, 2))).toBe(onDisk(1));
  expect(mockDownload).toHaveBeenCalledTimes(1);
});

test('nothing shows while it downloads; two tiles of one photo share the download; no signal falls back to the link', async () => {
  const waiting = held();
  const a = await renderHook(() => useSavedPhoto(link(2)));
  const b = await renderHook(() => useSavedPhoto(link(2)));
  const gone = await renderHook(() => useSavedPhoto(link(2)));
  await gone.unmount();
  expect(a.result.current.uri).toBeUndefined();
  expect(mockDownload).toHaveBeenCalledTimes(1);
  waiting.get(link(2))?.no();
  await settle();
  expect(a.result.current.uri).toBe(link(2));
  expect(b.result.current.uri).toBe(link(2));
  // The link itself can't be drawn either: say so.
  expect(a.result.current.failed()).toBe(false);
  expect(savedUri(link(2))).toBeNull();
});

test('other addresses are shown as they are', async () => {
  const { result, rerender } = await renderHook(({ u }: { u: string | undefined }) => useSavedPhoto(u), { initialProps: { u: 'https://p/1.jpg' as string | undefined } });
  expect(result.current.uri).toBe('https://p/1.jpg');
  expect(result.current.failed()).toBe(false);
  await rerender({ u: undefined });
  expect(result.current.uri).toBeUndefined();
  expect(result.current.failed()).toBe(false);
  expect(mockDownload).not.toHaveBeenCalled();
});

test('a copy that can’t be drawn is dropped and the server’s photo is shown instead', async () => {
  const { result } = await renderHook(() => useSavedPhoto(link(3)));
  await waitFor(() => expect(result.current.uri).toBe(onDisk(3)));
  await act(() => {
    expect(result.current.failed()).toBe(true);
  });
  expect(result.current.uri).toBe(link(3));
  expect(savedUri(link(3))).toBeNull();
});

test('fetching ahead: three at a time, the latest ask first, and one being looked at at once', async () => {
  const waiting = held();
  saveAhead([1, 2, 3, 4, 5].map((n) => link(n)));
  saveAhead([link(6), link(5), link(1), 'https://p/x.jpg']);
  expect([...waiting.keys()]).toEqual([1, 2, 3].map((n) => link(n)));
  await renderHook(() => useSavedPhoto(link(4)));
  expect(waiting.has(link(4))).toBe(true);
  waiting.get(link(1))?.ok();
  await settle();
  expect(savedUri(link(1))).toBe(onDisk(1));
  expect([...waiting.keys()].slice(4)).toEqual([link(6)]);
  // One that fails doesn't stop the rest.
  waiting.get(link(2))?.no();
  await settle();
  expect(waiting.has(link(5))).toBe(true);
  for (const w of waiting.values()) w.ok();
  await settle();
  expect(mockDownload).toHaveBeenCalledTimes(6);
  saveAhead([link(1)]);
  expect(mockDownload).toHaveBeenCalledTimes(6);
});

test('photos from the last time the app was open are found; part files and the oldest past the limit go', () => {
  mockDir.exists = true;
  mockDisk.set(`${onDisk('cut')}.part`, 1);
  mockDisk.set(onDisk('undated'), null);
  for (let n = 1; n <= MAX_FILES; n++) mockDisk.set(onDisk(n), n);
  expect(savedUri(link(MAX_FILES))).toBe(onDisk(MAX_FILES));
  expect(savedUri(link(1))).toBeNull();
  expect(mockDisk.size).toBe(MAX_FILES - DROP_EXTRA);
});

test('signing out deletes every copy, also one still downloading', async () => {
  await renderHook(() => useSavedPhoto(link(1)));
  await settle();
  expect(savedUri(link(1))).toBe(onDisk(1));
  const waiting = held();
  saveAhead([link(2)]);
  forgetSavedPhotos();
  waiting.get(link(2))?.ok();
  await settle();
  expect(mockDisk.size).toBe(0);
  expect(savedUri(link(1))).toBeNull();
});

test('a folder that can’t be read never throws: photos come from the server', () => {
  forgetSavedPhotos();
  mockDir.broken = true;
  expect(savedUri(link(1))).toBeNull();
  expect(() => forgetSavedPhotos()).not.toThrow();
});
