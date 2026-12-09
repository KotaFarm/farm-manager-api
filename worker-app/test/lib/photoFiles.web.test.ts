import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { fileBytes, forgetPhoto, keepPhoto, readPhoto, useShownUri } from '../../src/lib/photoFiles.web';

const blob = (text: string) => ({ text, size: text.length }) as unknown as Blob;
let links = 0;
const revoked: string[] = [];

beforeEach(() => {
  globalThis.fetch = jest.fn(async (uri: string) => {
    if (uri.startsWith('blob:dead')) throw new TypeError('Failed to fetch');
    return { blob: async () => blob(uri) };
  }) as never;
  URL.createObjectURL = jest.fn(() => `blob:shown-${++links}`);
  URL.revokeObjectURL = jest.fn((u: string) => void revoked.push(u));
});

test('a picked photo is copied into the browser and survives the tab closing', async () => {
  const kept = await keepPhoto('blob:https://app/1', 'c1');
  expect(kept).toBe('idb:c1');
  expect(await readPhoto(kept)).toEqual(blob('blob:https://app/1'));
  await forgetPhoto(kept);
  await expect(readPhoto(kept)).rejects.toThrow('Photo is gone');
});

test('if copying fails, the original address is kept; other addresses are read with fetch', async () => {
  expect(await keepPhoto('blob:dead', 'c2')).toBe('blob:dead');
  expect(await readPhoto('https://x/p.jpg')).toEqual(blob('https://x/p.jpg'));
  await expect(readPhoto('blob:dead')).rejects.toThrow();
  await forgetPhoto('https://x/p.jpg'); // not kept: nothing to do
});

test('forgetting never throws, even if the browser storage fails', async () => {
  const open = indexedDB.open;
  indexedDB.open = (() => {
    const req = { error: new Error('blocked') } as unknown as IDBOpenDBRequest;
    setTimeout(() => (req as unknown as { onerror: () => void }).onerror(), 0);
    return req;
  }) as never;
  await expect(forgetPhoto('idb:x')).resolves.toBeUndefined();
  indexedDB.open = open;
});

test('kept photos are shown through a blob: link that is let go afterwards', async () => {
  await keepPhoto('blob:https://app/2', 'c3');
  const { result, unmount, rerender } = await renderHook(({ uri }: { uri: string }) => useShownUri(uri), { initialProps: { uri: 'idb:c3' } });
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toMatch(/^blob:shown-/));
  const link = result.current as string;
  await rerender({ uri: 'https://x/server.jpg' });
  expect(result.current).toBe('https://x/server.jpg');
  expect(revoked).toContain(link);
  await rerender({ uri: 'idb:missing' });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(result.current).toBeUndefined();
  await unmount();
});

test('a link that arrives after the photo is gone from screen is let go at once', async () => {
  await keepPhoto('blob:https://app/3', 'c4');
  const { unmount } = await renderHook(() => useShownUri('idb:c4'));
  await unmount();
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled());
});

test('a failed read after leaving the screen changes nothing', async () => {
  const { unmount } = await renderHook(() => useShownUri('idb:never-kept'));
  await unmount();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
});

test('a video is kept under a name ending in its extension; its size is read from the browser copy', async () => {
  const kept = await keepPhoto('blob:https://app/v', 'c9', 'mov');
  expect(kept).toBe('idb:c9.mov');
  expect(await fileBytes(kept)).toBe('blob:https://app/v'.length);
  expect(await fileBytes('idb:gone')).toBe(0);
});
