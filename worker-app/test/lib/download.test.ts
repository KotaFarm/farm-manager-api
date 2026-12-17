import { Platform, Share } from 'react-native';
import { saveCsv } from '../../src/lib/download';

const mockFile = { create: jest.fn(), write: jest.fn() };
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    create = (...a: unknown[]) => mockFile.create(...a);
    write = (...a: unknown[]) => mockFile.write(...a);
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
  }
  return { File, Paths: { cache: { uri: 'file:///cache' } } };
});

const OS = Platform.OS;
const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  Platform.OS = OS;
  jest.restoreAllMocks();
});

test('web: saved as a download', async () => {
  Platform.OS = 'web';
  const saved = { document: g.document, URL: g.URL, Blob: g.Blob };
  const a = { href: '', download: '', click: jest.fn() };
  const revoke = jest.fn();
  g.document = { createElement: () => a };
  g.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: revoke };
  g.Blob = class {
    constructor(
      public parts: unknown[],
      public o: object,
    ) {}
  };
  expect(await saveCsv('expenses.csv', 'a,b\r\n')).toBe('saved');
  expect(a).toMatchObject({ href: 'blob:x', download: 'expenses.csv' });
  expect(a.click).toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledWith('blob:x');
  Object.assign(g, saved);
});

test('iPhone: writes the file and shares it', async () => {
  Platform.OS = 'ios';
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  expect(await saveCsv('expenses.csv', 'a,b\r\n')).toBe('shared');
  expect(mockFile.create).toHaveBeenCalledWith({ overwrite: true });
  expect(mockFile.write).toHaveBeenCalledWith('a,b\r\n');
  expect(share).toHaveBeenCalledWith({ url: 'file:///cache/expenses.csv' });
  share.mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
  expect(await saveCsv('expenses.csv', 'x')).toBe('cancelled');
});

test('Android: shares the text', async () => {
  Platform.OS = 'android';
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  expect(await saveCsv('expenses.csv', 'a,b')).toBe('shared');
  expect(share).toHaveBeenCalledWith({ title: 'expenses.csv', message: 'a,b' });
  share.mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
  expect(await saveCsv('expenses.csv', 'x')).toBe('cancelled');
});
