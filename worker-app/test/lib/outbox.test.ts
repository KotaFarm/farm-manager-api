import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, PhotoMissingError, api, uploadPhoto } from '../../src/lib/api';
import { discard, enqueue, listPending, ownerMark, syncOutbox, uploadPhotos, type PendingEntry } from '../../src/lib/outbox';

jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { createActivity: jest.fn(), createHarvest: jest.fn(), signPhotoUpload: jest.fn(), signExpenseFile: jest.fn(), updateHarvest: jest.fn(), deleteHarvest: jest.fn(), deleteActivity: jest.fn(), completeTask: jest.fn() },
  uploadPhoto: jest.fn(),
}));
const mockApi = api as unknown as {
  createActivity: jest.Mock; createHarvest: jest.Mock; signPhotoUpload: jest.Mock; signExpenseFile: jest.Mock;
  updateHarvest: jest.Mock; deleteHarvest: jest.Mock; deleteActivity: jest.Mock; completeTask: jest.Mock;
};
const mockUpload = uploadPhoto as jest.Mock;
const mockForget = jest.fn(async (_uri: string) => undefined);
jest.mock('../../src/lib/photoFiles', () => ({ forgetPhoto: (uri: string) => mockForget(uri) }));
const mockQueue = jest.fn(async (..._a: unknown[]) => undefined);
const mockSendOriginals = jest.fn(async (_t: string) => 0);
jest.mock('../../src/lib/driveOriginals', () => ({
  queueOriginals: (...a: unknown[]) => mockQueue(...a),
  sendOriginals: (t: string) => mockSendOriginals(t),
}));

const entry = (clientId: string, photos: PendingEntry['photos'] = []): PendingEntry => ({
  payload: { activityDate: '2026-11-29', clientId, lines: [{ activityTypeId: '2', workerCount: 1, hoursEach: 1 }] },
  photos,
  queuedAt: '2026-11-29T10:00:00Z',
});

beforeEach(async () => {
  await AsyncStorage.clear();
  // Reset only our mocks (resetAllMocks would also wipe the AsyncStorage mock).
  [mockApi.createActivity, mockApi.createHarvest, mockApi.signPhotoUpload, mockApi.signExpenseFile, mockApi.updateHarvest, mockApi.deleteHarvest, mockApi.deleteActivity, mockApi.completeTask, mockUpload].forEach((m) => m.mockReset());
});

test('queue: add, list, discard', async () => {
  expect(await listPending()).toEqual([]);
  await enqueue(entry('a'));
  await enqueue(entry('b'));
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['a', 'b']);
  await discard('a');
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['b']);
});

test('sends everything and empties the queue', async () => {
  await enqueue(entry('a'));
  await enqueue(entry('b'));
  mockApi.createActivity.mockResolvedValue({});
  expect(await syncOutbox('tok')).toEqual({ sent: 2, remaining: 0, needsLogin: false, error: undefined });
  expect(mockApi.createActivity).toHaveBeenCalledWith('tok', entry('a').payload, undefined);
  expect(await listPending()).toEqual([]);
});

test('sends harvests to the harvest endpoint, with their photos', async () => {
  const harvest: PendingEntry = {
    kind: 'harvest',
    label: 'Okra · 2 kg',
    payload: { harvestDate: '2026-11-29', clientId: 'h1', cropId: '17', weightKg: 2 },
    photos: [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }],
    queuedAt: 'x',
  };
  await enqueue(harvest);
  await enqueue(entry('a'));
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/1.jpg');
  mockApi.createHarvest.mockResolvedValue({});
  mockApi.createActivity.mockResolvedValue({});
  expect((await syncOutbox('tok')).sent).toBe(2);
  expect(mockApi.createHarvest).toHaveBeenCalledWith('tok', {
    ...harvest.payload,
    photos: [{ url: 'https://s/1.jpg', source: 'SUPABASE' }],
  }, undefined);
  expect(mockForget).toHaveBeenCalledWith('file:///1.jpg');
  expect(mockApi.createActivity).toHaveBeenCalledWith('tok', entry('a').payload, undefined);
});

test('owners upload photos for their farm', async () => {
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/1.jpg');
  expect(await uploadPhotos('otok', [{ uri: 'file:///1.jpg', mimeType: 'image/png' }], 'f1')).toEqual([
    { url: 'https://s/1.jpg', source: 'SUPABASE' },
  ]);
  expect(mockApi.signPhotoUpload).toHaveBeenCalledWith('otok', 'image/png', 'f1');
});

test('a PDF invoice is signed by the expense upload, keeping its file name', async () => {
  mockApi.signExpenseFile.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/a.pdf');
  expect(await uploadPhotos('otok', [{ uri: 'file:///bill.pdf', mimeType: 'application/pdf', caption: 'Invoice.pdf' }], 'f1')).toEqual([
    { url: 'https://s/a.pdf', source: 'SUPABASE', caption: 'Invoice.pdf' },
  ]);
  expect(mockApi.signExpenseFile).toHaveBeenCalledWith('otok', 'application/pdf', 'f1');
  expect(mockApi.signPhotoUpload).not.toHaveBeenCalled();
});

test('uploads photos first and sends their URLs; never re-uploads', async () => {
  await enqueue(entry('a', [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///2.jpg', mimeType: 'image/png', uploadedUrl: 'https://s/2.png' }]));
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/1.jpg');
  mockApi.createActivity.mockResolvedValue({});
  await syncOutbox('tok');
  expect(mockApi.signPhotoUpload).toHaveBeenCalledTimes(1);
  expect(mockApi.signPhotoUpload).toHaveBeenCalledWith('tok', 'image/jpeg', undefined);
  expect(mockApi.createActivity.mock.calls[0][1].photos).toEqual([
    { url: 'https://s/1.jpg', source: 'SUPABASE' },
    { url: 'https://s/2.png', source: 'SUPABASE' },
  ]);
});

test('if the server has no photo storage, the work is sent without the photo', async () => {
  await enqueue(entry('a', [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }]));
  mockApi.signPhotoUpload.mockRejectedValue(new ApiError('not set up', 503));
  mockApi.createActivity.mockResolvedValue({});
  expect((await syncOutbox('tok')).sent).toBe(1);
  expect(mockApi.createActivity.mock.calls[0][1].photos).toBeUndefined();
});

test('offline: stops, keeps everything, remembers the error', async () => {
  await enqueue(entry('a'));
  await enqueue(entry('b'));
  mockApi.createActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  expect(await syncOutbox('tok')).toEqual({ sent: 0, remaining: 2, needsLogin: false, error: 'No internet connection' });
  expect(mockApi.createActivity).toHaveBeenCalledTimes(1);
  const left = await listPending();
  expect(left[0]).toMatchObject({ lastError: 'No internet connection', stuck: false });
  expect(left[1].lastError).toBeUndefined();
});

test('photo upload hiccups keep the entry for later', async () => {
  await enqueue(entry('a', [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }]));
  mockApi.signPhotoUpload.mockResolvedValue({});
  mockUpload.mockRejectedValue(new ApiError('No internet connection', 0));
  expect((await syncOutbox('tok')).remaining).toBe(1);
  expect(mockApi.createActivity).not.toHaveBeenCalled();
});

test('a photo the phone lost is left out, and the entry and those behind it still go', async () => {
  await enqueue(entry('a', [{ uri: 'blob:https://app/gone', mimeType: 'image/jpeg' }]));
  await enqueue(entry('b'));
  mockApi.signPhotoUpload.mockResolvedValue({});
  mockUpload.mockRejectedValue(new PhotoMissingError());
  mockApi.createActivity.mockResolvedValue({});
  expect(await syncOutbox('tok')).toMatchObject({ sent: 2, remaining: 0 });
  expect(mockApi.createActivity.mock.calls[0][1]).not.toHaveProperty('photos');
});

test('expired login: stops and asks for login', async () => {
  await enqueue(entry('a'));
  mockApi.createActivity.mockRejectedValue(new ApiError('Login expired', 401));
  expect(await syncOutbox('tok')).toMatchObject({ needsLogin: true, remaining: 1 });
});

test('a rejected entry is marked stuck and the rest still go', async () => {
  await enqueue(entry('bad'));
  await enqueue(entry('good'));
  mockApi.createActivity.mockRejectedValueOnce(new ApiError('Unknown zone', 400)).mockResolvedValueOnce({});
  expect(await syncOutbox('tok')).toMatchObject({ sent: 1, remaining: 1, error: 'Unknown zone' });
  expect(await listPending()).toEqual([expect.objectContaining({ stuck: true, lastError: 'Unknown zone' })]);
});

test('unexpected errors count as retryable', async () => {
  await enqueue(entry('a'));
  mockApi.createActivity.mockRejectedValue('boom');
  expect(await syncOutbox('tok')).toMatchObject({ remaining: 1, error: 'boom' });
});

test('entries saved while sending are kept; concurrent syncs share one run', async () => {
  await enqueue(entry('a'));
  let release!: () => void;
  mockApi.createActivity.mockImplementation(() => new Promise<void>((r) => (release = r)));
  const first = syncOutbox('tok');
  const second = syncOutbox('tok');
  expect(second).toBe(first);
  await new Promise((r) => setTimeout(r, 0));
  await enqueue(entry('new'));
  release();
  expect(await first).toMatchObject({ sent: 1, remaining: 1 });
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['new']);
  // after finishing, a new sync starts a new run
  mockApi.createActivity.mockResolvedValue({});
  expect(syncOutbox('tok')).not.toBe(first);
});

test('on a shared phone, each worker sends and sees only their own entries', async () => {
  await enqueue({ ...entry('ramesh'), by: 'w-ramesh' });
  await enqueue({ ...entry('sita'), by: 'w-sita' });
  await enqueue(entry('old')); // saved before entries were marked: goes with whoever is logged in
  mockApi.createActivity.mockResolvedValue({ id: 'x' });

  expect((await listPending('w-sita')).map((e) => e.payload.clientId)).toEqual(['sita', 'old']);
  expect(await syncOutbox('sita-token', 'w-sita')).toEqual({ sent: 2, remaining: 0, needsLogin: false, error: undefined });
  expect(mockApi.createActivity.mock.calls.map((c) => [c[0], c[1].clientId])).toEqual([
    ['sita-token', 'sita'],
    ['sita-token', 'old'],
  ]);
  // Ramesh's entry waits for Ramesh's own login.
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['ramesh']);
  expect(await listPending('w-sita')).toEqual([]);
});

const change = (kind: 'delete-work' | 'delete-harvest' | 'fix-harvest', id: string, extra = {}): PendingEntry => ({
  kind, id, payload: { clientId: `fix-${id}`, ...extra }, photos: [], queuedAt: '2026-11-29T10:00:00Z',
});

test('fixes and deletes of sent entries are sent in order; an entry already gone counts as deleted', async () => {
  await enqueue(change('fix-harvest', '9', { weightKg: 3, quality: null, notes: 'x' }));
  await enqueue(change('delete-harvest', '8'));
  await enqueue(change('delete-work', '4'));
  mockApi.updateHarvest.mockResolvedValue({});
  mockApi.deleteHarvest.mockRejectedValue(new ApiError('Harvest not found', 404));
  mockApi.deleteActivity.mockResolvedValue({});
  expect(await syncOutbox('tok')).toEqual({ sent: 3, remaining: 0, needsLogin: false, error: undefined });
  expect(mockApi.updateHarvest).toHaveBeenCalledWith('tok', '9', { weightKg: 3, quality: null, notes: 'x' }, undefined); // a worker's token names the farm
  expect(mockApi.deleteHarvest).toHaveBeenCalledWith('tok', undefined, '8');
  expect(mockApi.deleteActivity).toHaveBeenCalledWith('tok', '4');
  expect(await listPending()).toEqual([]);
});

test("an owner's harvest fix carries the photos added, uploaded once", async () => {
  const fix: PendingEntry = { ...change('fix-harvest', '9', {}), photos: [{ uri: 'file:///waiting-photos/late.jpg', mimeType: 'image/jpeg' }], farmId: 'f1', by: ownerMark('f1') };
  await enqueue(fix);
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/late.jpg');
  mockApi.updateHarvest.mockResolvedValue({});
  expect((await syncOutbox('gtok', ownerMark('f1'))).sent).toBe(1);
  expect(mockApi.updateHarvest).toHaveBeenCalledWith('gtok', '9', { photos: [expect.objectContaining({ url: 'https://s/late.jpg', source: 'SUPABASE' })] }, 'f1');
  expect(await listPending()).toEqual([]);
});

test('a refused fix stays, marked stuck; no signal keeps it waiting', async () => {
  await enqueue(change('fix-harvest', '9', { weightKg: 3 }));
  await enqueue(change('delete-work', '4'));
  mockApi.updateHarvest.mockRejectedValue(new ApiError('Harvest not found', 404));
  mockApi.deleteActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  const r = await syncOutbox('tok');
  expect(r.sent).toBe(0);
  const [fix, del] = await listPending();
  expect(fix.stuck).toBe(true);
  expect(del.stuck).toBe(false);
});

test("an owner's entry goes to their farm, only with the owner's sync, and its photos are cleaned up", async () => {
  const owned: PendingEntry = { ...entry('o', [{ uri: 'file:///waiting-photos/o.jpg', mimeType: 'image/jpeg' }]), farmId: 'f1', by: ownerMark('f1') };
  await enqueue(owned);
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/o.jpg');
  mockApi.createActivity.mockResolvedValue({});
  // A worker's sync on the same phone leaves it alone.
  expect(await syncOutbox('wtok', 'w1')).toMatchObject({ sent: 0, remaining: 0 });
  expect(mockApi.createActivity).not.toHaveBeenCalled();
  expect(await syncOutbox('otok', ownerMark('f1'))).toMatchObject({ sent: 1, remaining: 0 });
  expect(mockApi.signPhotoUpload).toHaveBeenCalledWith('otok', 'image/jpeg', 'f1');
  expect(mockApi.createActivity).toHaveBeenCalledWith('otok', { ...owned.payload, photos: [{ url: 'https://s/o.jpg', source: 'SUPABASE' }] }, 'f1');
  expect(mockForget).toHaveBeenCalledWith('file:///waiting-photos/o.jpg');
});

test('a task marked done goes with its photos and note; a task deleted meanwhile counts as done; no signal keeps it', async () => {
  const done = (id: string, clientId: string, note?: string): PendingEntry => ({
    kind: 'task-done',
    id,
    label: 'Fix the drip line',
    payload: { clientId, doneOn: '2026-12-05', ...(note ? { note } : {}) },
    photos: [{ uri: `file:///waiting-photos/${clientId}.jpg`, mimeType: 'image/jpeg' }],
    queuedAt: 'x',
    farmId: 'f1',
    by: ownerMark('f1'),
  });
  await enqueue(done('5', 't1', 'all fixed'));
  await enqueue(done('6', 't2'));
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValueOnce('https://s/t1.jpg').mockResolvedValueOnce('https://s/t2.jpg');
  mockApi.completeTask.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError('Task not found', 404));
  expect(await syncOutbox('otok', ownerMark('f1'))).toMatchObject({ sent: 2, remaining: 0 });
  expect(mockApi.completeTask).toHaveBeenCalledWith('otok', 'f1', '5', { doneOn: '2026-12-05', note: 'all fixed', photos: [{ url: 'https://s/t1.jpg', source: 'SUPABASE' }] });
  expect(mockApi.completeTask).toHaveBeenCalledWith('otok', 'f1', '6', { doneOn: '2026-12-05', photos: [{ url: 'https://s/t2.jpg', source: 'SUPABASE' }] });
  expect(mockForget).toHaveBeenCalledWith('file:///waiting-photos/t2.jpg');
  expect(await listPending()).toEqual([]);

  await enqueue({ ...done('7', 't3'), photos: [] });
  mockApi.completeTask.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  expect(await syncOutbox('otok', ownerMark('f1'))).toMatchObject({ sent: 0, remaining: 1 });
  expect(mockApi.completeTask).toHaveBeenLastCalledWith('otok', 'f1', '7', { doneOn: '2026-12-05' });
});

test('discarding an entry deletes its waiting photos too', async () => {
  await enqueue(entry('x', [{ uri: 'file:///waiting-photos/x.jpg', mimeType: 'image/jpeg' }]));
  await discard('x');
  expect(await listPending()).toEqual([]);
  expect(mockForget).toHaveBeenCalledWith('file:///waiting-photos/x.jpg');
  await discard('not-there');
});

test('a photo caption (e.g. the field of a photo update) goes with the photo', async () => {
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/c.jpg');
  expect(await uploadPhotos('tok', [{ uri: 'file:///c.jpg', mimeType: 'image/jpeg', caption: 'Okra Field' }])).toEqual([
    { url: 'https://s/c.jpg', source: 'SUPABASE', caption: 'Okra Field' },
  ]);
});

test('when and where a photo was taken go with it; half a place does not', async () => {
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/d.jpg');
  expect(
    await uploadPhotos('tok', [
      { uri: 'file:///d.jpg', mimeType: 'image/jpeg', takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.18, longitude: 75.83 },
      { uri: 'file:///e.jpg', mimeType: 'image/jpeg', latitude: 25.18 },
    ]),
  ).toEqual([
    { url: 'https://s/d.jpg', source: 'SUPABASE', takenAt: '2026-12-01T09:14:22+05:30', latitude: 25.18, longitude: 75.83 },
    { url: 'https://s/d.jpg', source: 'SUPABASE' },
  ]);
});

test("a saved photo's original waits for Google Drive; the originals go after the queue is sent", async () => {
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/1.jpg');
  mockApi.createActivity.mockResolvedValue({});
  mockForget.mockClear();
  mockSendOriginals.mockClear();
  await enqueue({ ...entry('o', [{ uri: 'file:///small.jpg', mimeType: 'image/jpeg', original: 'file:///full.jpg', originalType: 'image/heic' }]), farmId: 'f1' });
  await syncOutbox('tok');
  expect(mockQueue).toHaveBeenCalledWith([expect.objectContaining({ original: 'file:///full.jpg', uploadedUrl: 'https://s/1.jpg' })], 'f1');
  expect(mockForget).toHaveBeenCalledWith('file:///small.jpg');
  expect(mockForget).not.toHaveBeenCalledWith('file:///full.jpg');
  expect(mockSendOriginals).toHaveBeenCalledWith('tok');
});

test('no signal: the originals wait too', async () => {
  mockApi.createActivity.mockRejectedValue(new ApiError('No internet connection', 0));
  mockSendOriginals.mockClear();
  await enqueue(entry('n'));
  await syncOutbox('tok');
  expect(mockSendOriginals).not.toHaveBeenCalled();
});

test('discarding a photo deletes its original too', async () => {
  mockForget.mockClear();
  await enqueue(entry('d', [{ uri: 'file:///s.jpg', mimeType: 'image/jpeg', original: 'file:///f.jpg' }]));
  await discard('d');
  expect(mockForget).toHaveBeenCalledWith('file:///s.jpg');
  expect(mockForget).toHaveBeenCalledWith('file:///f.jpg');
});

test('an entry discarded while a send is running is neither sent nor put back', async () => {
  await enqueue(entry('a'));
  await enqueue(entry('b'));
  await enqueue(entry('c'));
  // "a" takes a while (weak signal); meanwhile the worker deletes waiting entry "b", and "c" is refused.
  let finishA: () => void = () => undefined;
  mockApi.createActivity
    .mockImplementationOnce(() => new Promise<void>((r) => (finishA = r)))
    .mockRejectedValueOnce(new ApiError('That field was deleted', 400));
  const run = syncOutbox('tok');
  await new Promise((r) => setTimeout(r, 0));
  await discard('b');
  finishA();
  const out = await run;
  expect(mockApi.createActivity.mock.calls.map((c) => c[1].clientId)).toEqual(['a', 'c']);
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['c']);
  expect(out).toMatchObject({ sent: 1, remaining: 1 });
  // Discarding with no send running leaves nothing behind for the next run.
  await enqueue(entry('d'));
  await discard('d');
  await enqueue(entry('e'));
  mockApi.createActivity.mockResolvedValue({});
  await syncOutbox('tok');
  expect(mockApi.createActivity.mock.calls.at(-1)?.[1].clientId).toBe('e');
});

test('a sent video stays on the phone until it is in Drive (it is its own original)', async () => {
  mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
  mockUpload.mockResolvedValue('https://s/videos/v.mp4');
  mockApi.createActivity.mockResolvedValue({});
  mockForget.mockClear();
  const video = { uri: 'file:///v.mp4', mimeType: 'video/mp4', original: 'file:///v.mp4', originalType: 'video/mp4' };
  await enqueue(entry('v', [video]));
  await syncOutbox('tok');
  expect(mockApi.createActivity.mock.calls[0][1].photos).toEqual([{ url: 'https://s/videos/v.mp4', source: 'SUPABASE' }]);
  expect(mockQueue).toHaveBeenCalledWith([expect.objectContaining({ original: 'file:///v.mp4', uploadedUrl: 'https://s/videos/v.mp4' })], undefined);
  expect(mockForget).not.toHaveBeenCalledWith('file:///v.mp4');
});

test("a video the server won't take (month's video space used up) is left out and deleted; the entry still goes", async () => {
  mockApi.createActivity.mockResolvedValue({});
  mockForget.mockClear();
  const video = { uri: 'file:///v.mp4', mimeType: 'video/mp4', original: 'file:///v.mp4', originalType: 'video/mp4' };
  await enqueue(entry('v', [video, { uri: 'file:///p.jpg', mimeType: 'image/jpeg' }]));
  mockApi.signPhotoUpload.mockImplementation(async (_t: string, type: string) => {
    if (type.startsWith('video/')) throw new ApiError("This month's space for videos is used up.", 403);
    return { uploadUrl: 'u' };
  });
  mockUpload.mockResolvedValue('https://s/p.jpg');
  expect(await syncOutbox('tok')).toMatchObject({ sent: 1, remaining: 0 });
  expect(mockApi.createActivity.mock.calls[0][1].photos).toEqual([{ url: 'https://s/p.jpg', source: 'SUPABASE' }]);
  expect(mockForget).toHaveBeenCalledWith('file:///v.mp4');
});

test('a video refused for a login or rate limit waits like any photo', async () => {
  await enqueue(entry('v', [{ uri: 'file:///v.mp4', mimeType: 'video/mp4' }]));
  mockApi.signPhotoUpload.mockRejectedValue(new ApiError('slow down', 429));
  expect((await syncOutbox('tok')).remaining).toBe(1);
  expect(mockApi.createActivity).not.toHaveBeenCalled();
});

describe('upload progress (Gagan, Dec 2026: "how to know if they uploaded")', () => {
  const { photoUpload, recentlySent, resetUploads } = jest.requireActual<typeof import('../../src/lib/uploadStatus')>('../../src/lib/uploadStatus');
  const photo = (n: number) => ({ uri: `file:///${n}.jpg`, mimeType: 'image/jpeg' });
  beforeEach(() => resetUploads());

  test('each uploaded address is saved on the waiting entry at once, so a send cut short never uploads it again', async () => {
    await enqueue(entry('a', [photo(1), photo(2)]));
    mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
    mockUpload.mockImplementation(async (_s: unknown, uri: string, onProgress: (n: number) => void) => {
      onProgress(0.5);
      expect(photoUpload(uri)).toEqual({ state: 'sending', progress: 0.5 });
      if (uri.endsWith('2.jpg')) throw new ApiError('No internet connection', 0);
      return 'https://s/1.jpg';
    });
    const result = await syncOutbox('tok');
    expect(result.remaining).toBe(1);
    const [waiting] = await listPending();
    expect(waiting.photos.map((p) => p.uploadedUrl)).toEqual(['https://s/1.jpg', undefined]);
    expect(photoUpload('file:///1.jpg')).toEqual({ state: 'done' });
    // No signal is not a failure: it just waits.
    expect(photoUpload('file:///2.jpg')).toBeUndefined();

    mockUpload.mockReset().mockResolvedValue('https://s/2.jpg');
    mockApi.createActivity.mockResolvedValue({});
    expect((await syncOutbox('tok')).sent).toBe(1);
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(mockApi.createActivity.mock.calls[0][1].photos.map((p: { url: string }) => p.url)).toEqual(['https://s/1.jpg', 'https://s/2.jpg']);
    // Sent: its photos have nothing more to show, and "Sent ✓" says so for a while.
    expect(photoUpload('file:///1.jpg')).toBeUndefined();
    expect(recentlySent()).toEqual([expect.objectContaining({ clientId: 'a', label: 'Work', photos: 2 })]);
  });

  test('a refused upload is marked failed until the next try', async () => {
    await enqueue(entry('a', [photo(1)]));
    mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
    mockUpload.mockRejectedValue(new ApiError('Photo upload failed', 400));
    const result = await syncOutbox('tok');
    expect(result.remaining).toBe(1);
    expect(photoUpload('file:///1.jpg')).toEqual({ state: 'failed' });
  });

  test('photos go up three at a time and keep their order', async () => {
    const photos = [1, 2, 3, 4, 5].map(photo);
    mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
    let running = 0;
    let most = 0;
    mockUpload.mockImplementation(async (_s: unknown, uri: string) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, uri.endsWith('1.jpg') ? 20 : 1));
      running -= 1;
      return uri.replace('file:///', 'https://s/');
    });
    expect((await uploadPhotos('tok', photos)).map((p) => p.url)).toEqual(photos.map((p) => p.uri.replace('file:///', 'https://s/')));
    expect(most).toBe(3);
  });

  test('the first error is thrown once the uploads already going have finished', async () => {
    mockApi.signPhotoUpload.mockResolvedValue({ uploadUrl: 'u' });
    mockUpload.mockImplementation(async (_s: unknown, uri: string) => {
      if (uri.endsWith('1.jpg')) throw new ApiError('No internet connection', 0);
      await new Promise((r) => setTimeout(r, 5));
      return 'https://s/x.jpg';
    });
    const photos = [1, 2, 3, 4].map(photo);
    await expect(uploadPhotos('tok', photos)).rejects.toMatchObject({ status: 0 });
    // 2 and 3 had started and finished; 4 never started.
    expect(photos.map((p) => !!(p as { uploadedUrl?: string }).uploadedUrl)).toEqual([false, true, true, false]);
  });

  test('"Sent ✓" names each kind of entry', async () => {
    const { sentLabel } = jest.requireActual<typeof import('../../src/lib/outbox')>('../../src/lib/outbox');
    expect(sentLabel({ ...entry('a'), label: 'Weeding' } as PendingEntry)).toBe('Weeding');
    expect(sentLabel(entry('a'))).toBe('Work');
    expect(sentLabel({ ...entry('a'), payload: { ...(entry('a').payload as object), lines: [] } } as unknown as PendingEntry)).toBe('Photo update');
    expect(sentLabel({ kind: 'harvest', label: 'Okra · 2 kg' } as PendingEntry)).toBe('Okra · 2 kg');
    expect(sentLabel({ kind: 'task-done', label: 'Fix the fence' } as PendingEntry)).toBe('Fix the fence');
    expect(sentLabel({ kind: 'fix-harvest' } as PendingEntry)).toBe('Harvest photos');
  });
});

test('a failed save of the outbox does not block the next one', async () => {
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
  await expect(enqueue(entry('a'))).rejects.toThrow('disk full');
  await enqueue(entry('b'));
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['b']);
});
