import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, api, sendToDrive } from '../../src/lib/api';
import { KEEP_DAYS, MAX_BYTES, MAX_TRIES, MAX_WAITING, queueOriginals, sendOriginals, type DriveOriginal } from '../../src/lib/driveOriginals';
import { setPreviewing } from '../../src/lib/preview';
import { KEYS, load, save } from '../../src/lib/storage';

jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { driveTicket: jest.fn() },
  sendToDrive: jest.fn(),
}));
const mockTicket = api.driveTicket as jest.Mock;
const mockSend = sendToDrive as jest.Mock;
const mockForget = jest.fn(async (_uri: string) => undefined);
const mockRead = jest.fn(async (_uri: string): Promise<Blob> => ({ size: 1000 }) as Blob);
jest.mock('../../src/lib/photoFiles', () => ({
  forgetPhoto: (uri: string) => mockForget(uri),
  readPhoto: (uri: string) => mockRead(uri),
}));

const NOW = Date.UTC(2026, 11, 5);
const item = (uri: string, more: Partial<DriveOriginal> = {}): DriveOriginal => ({ uri, type: 'image/jpeg', url: `https://s/${uri}`, since: NOW, tries: 0, ...more });
const waiting = async () => (await load<DriveOriginal[]>(KEYS.driveOriginals)) ?? [];

beforeEach(async () => {
  await AsyncStorage.clear();
  [mockTicket, mockSend, mockForget, mockRead].forEach((m) => m.mockClear());
  mockRead.mockImplementation(async () => ({ size: 1000 }) as Blob);
  mockTicket.mockResolvedValue({ uploadUrl: 'https://script', folder: 'Daily Work_Images', name: 'n.jpg', expires: 1, signature: 's' });
  mockSend.mockResolvedValue(undefined);
});

test('saved photos with an original wait in line; the rest are skipped; the oldest go past the limit', async () => {
  await queueOriginals([{ original: 'a', originalType: 'image/heic', uploadedUrl: 'https://s/a' }, { uploadedUrl: 'https://s/b' }, { original: 'c' }], 'f1', NOW);
  expect(await waiting()).toEqual([{ uri: 'a', type: 'image/heic', url: 'https://s/a', farmId: 'f1', since: NOW, tries: 0 }]);
  await queueOriginals([{ uploadedUrl: 'x' }]);
  expect(await waiting()).toHaveLength(1);
  const many = Array.from({ length: MAX_WAITING }, (_, i) => ({ original: `p${i}`, uploadedUrl: `u${i}` }));
  await queueOriginals(many, undefined, NOW);
  const all = await waiting();
  expect(all).toHaveLength(MAX_WAITING);
  expect(all[0]).toMatchObject({ uri: 'p0', type: 'image/jpeg' });
  expect(all[0].farmId).toBeUndefined();
  expect(mockForget).toHaveBeenCalledWith('a');
});

test('sends each with its own ticket, then deletes it from the phone', async () => {
  await save(KEYS.driveOriginals, [item('a', { farmId: 'f1' }), item('b')]);
  expect(await sendOriginals('tok', NOW)).toBe(2);
  expect(mockTicket).toHaveBeenCalledWith('tok', 'https://s/a', 'image/jpeg', 'f1');
  expect(mockTicket).toHaveBeenCalledWith('tok', 'https://s/b', 'image/jpeg', undefined);
  expect(mockSend).toHaveBeenCalledTimes(2);
  expect(mockForget.mock.calls.map((c) => c[0])).toEqual(['a', 'b']);
  expect(await waiting()).toEqual([]);
});

test('no signal, a login to renew or Drive not set up yet: everything waits for later', async () => {
  for (const status of [0, 401, 503, 502]) {
    await save(KEYS.driveOriginals, [item('a'), item('b')]);
    mockTicket.mockRejectedValueOnce(new ApiError('x', status));
    expect(await sendOriginals('tok', NOW)).toBe(0);
    expect(await waiting()).toEqual([item('a'), item('b')]);
  }
  await save(KEYS.driveOriginals, [item('a')]);
  mockSend.mockRejectedValueOnce(new Error('weird'));
  await sendOriginals('tok', NOW);
  expect(await waiting()).toEqual([item('a')]);
  expect(mockForget).not.toHaveBeenCalled();
});

test('a refusal counts a try; deleted photos, gone or too big files, old and much-refused ones are dropped', async () => {
  const old = NOW - (KEEP_DAYS + 1) * 86_400_000;
  await save(KEYS.driveOriginals, [item('refused'), item('deleted'), item('gone'), item('big'), item('old', { since: old }), item('tried', { tries: MAX_TRIES })]);
  mockTicket.mockImplementation(async (_t: string, url: string) => {
    if (url.endsWith('refused')) throw new ApiError('bad', 400);
    if (url.endsWith('deleted')) throw new ApiError('gone', 404);
    return {};
  });
  mockRead.mockImplementation(async (uri: string) => {
    if (uri === 'gone') throw new Error('no file');
    return { size: uri === 'big' ? MAX_BYTES + 1 : 10 } as Blob;
  });
  expect(await sendOriginals('tok', NOW)).toBe(0);
  expect(await waiting()).toEqual([item('refused', { tries: 1 })]);
  expect(mockForget.mock.calls.map((c) => c[0]).sort()).toEqual(['big', 'deleted', 'gone', 'old', 'tried']);
});

test('originals added while sending are kept; calls at once share one run; nothing goes while previewing', async () => {
  await save(KEYS.driveOriginals, [item('a')]);
  mockSend.mockImplementationOnce(async () => {
    await queueOriginals([{ original: 'late', uploadedUrl: 'u' }], undefined, NOW);
  });
  const [one, two] = await Promise.all([sendOriginals('tok', NOW), sendOriginals('tok', NOW)]);
  expect([one, two]).toEqual([1, 1]);
  expect((await waiting()).map((x) => x.uri)).toEqual(['late']);

  setPreviewing(true);
  try {
    expect(await sendOriginals('tok', NOW)).toBe(0);
    expect((await waiting()).map((x) => x.uri)).toEqual(['late']);
  } finally {
    setPreviewing(false);
  }
});

test('a broken store never throws out of a sync', async () => {
  const spy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
  expect(await sendOriginals('tok')).toBe(0);
  spy.mockRestore();
});
