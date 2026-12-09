const mockFiles = new Map<string, boolean>();
const mockMove = jest.fn();
let mockDirExists = false;
const mockCreate = jest.fn((_o: object) => {
  mockDirExists = true;
});
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return mockDirExists;
    }
    create(o: object) {
      mockCreate(o);
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return mockFiles.get(this.uri) ?? false;
    }
    get size() {
      if (this.uri.includes('broken')) throw new Error('locked');
      return this.uri.includes('nosize') ? null : 1234;
    }
    async move(to: { uri: string }) {
      mockMove(this.uri, to.uri);
    }
    delete() {
      if (this.uri.includes('broken')) throw new Error('locked');
      mockFiles.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: { uri: 'file:///docs' } } };
});

import { renderHook } from '@testing-library/react-native';
import { fileBytes, forgetPhoto, keepPhoto, readPhoto, useShownUri } from '../../src/lib/photoFiles';

beforeEach(() => {
  mockFiles.clear();
  mockMove.mockReset();
  mockCreate.mockClear();
  mockDirExists = false;
});

test('a photo is moved out of the cache into the app documents folder', async () => {
  expect(await keepPhoto('file:///cache/a.jpg', 'c1')).toBe('file:///docs/waiting-photos/c1.jpg');
  expect(mockCreate).toHaveBeenCalledWith({ intermediates: true, idempotent: true });
  expect(mockMove).toHaveBeenCalledWith('file:///cache/a.jpg', 'file:///docs/waiting-photos/c1.jpg');
  // The folder is made once.
  await keepPhoto('file:///cache/b.jpg', 'c2');
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

test('if the move fails, the original address is kept', async () => {
  mockMove.mockImplementation(() => {
    throw new Error('disk full');
  });
  expect(await keepPhoto('file:///cache/a.jpg', 'c1')).toBe('file:///cache/a.jpg');
});

test('reads bytes with fetch; forgets only kept photos, never throwing', async () => {
  const blob = { size: 1 };
  globalThis.fetch = jest.fn(async () => ({ blob: async () => blob })) as never;
  expect(await readPhoto('file:///docs/waiting-photos/c1.jpg')).toBe(blob);

  mockFiles.set('file:///docs/waiting-photos/c1.jpg', true);
  await forgetPhoto('file:///docs/waiting-photos/c1.jpg');
  expect(mockFiles.has('file:///docs/waiting-photos/c1.jpg')).toBe(false);
  await forgetPhoto('file:///docs/waiting-photos/gone.jpg'); // not there: fine
  mockFiles.set('file:///docs/waiting-photos/broken.jpg', true);
  await expect(forgetPhoto('file:///docs/waiting-photos/broken.jpg')).resolves.toBeUndefined();
  mockFiles.set('file:///cache/other.jpg', true);
  await forgetPhoto('file:///cache/other.jpg'); // not ours: left alone
  expect(mockFiles.has('file:///cache/other.jpg')).toBe(true);
});

test('phones show the file address as is', async () => {
  const { result } = await renderHook(() => useShownUri('file:///x.jpg'));
  expect(result.current).toBe('file:///x.jpg');
});

test('a video keeps its own extension; sizes are read from the file (0 when unknown)', async () => {
  expect(await keepPhoto('file:///cache/v.mp4', 'c3', 'mp4')).toBe('file:///docs/waiting-photos/c3.mp4');
  expect(await fileBytes('file:///docs/waiting-photos/c3.mp4')).toBe(1234);
  expect(await fileBytes('file:///docs/waiting-photos/nosize.mp4')).toBe(0);
  expect(await fileBytes('file:///docs/waiting-photos/broken.mp4')).toBe(0);
});
