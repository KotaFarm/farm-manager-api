import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ApiError, api } from '../../src/lib/api';
import { discard, enqueue, listPending, syncOutbox, type PendingEntry } from '../../src/lib/outbox';
import { saveOwnerEntry } from '../../src/lib/ownerOutbox';
import { PREVIEW_ONLY, PreviewSessionContext, peekingAs, previewing, setPeekingAs, setPreviewing } from '../../src/lib/preview';
import { KEYS, load, save } from '../../src/lib/storage';
import { SessionProvider, useSession } from '../../src/lib/session';

jest.mock('../../src/lib/photoFiles', () => ({ forgetPhoto: jest.fn(async () => undefined) }));

const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
const entry: PendingEntry = {
  payload: { activityDate: '2026-12-04', clientId: 'a', lines: [] },
  photos: [],
  queuedAt: '2026-12-04T10:00:00Z',
  by: 'w1',
};
const peekSession = { token: 'peek', expiresAt: '2999-01-01', worker: { id: 'w9', name: 'Sita' }, farm: { id: 'f1', name: 'K', slug: 'k' } };

let fetchMock: jest.Mock;
beforeEach(async () => {
  await AsyncStorage.clear();
  setPreviewing(false);
  fetchMock = jest.fn(async () => ok({}));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => setPreviewing(false));

test('the flag starts off and follows setPreviewing', () => {
  expect(previewing()).toBe(false);
  setPreviewing(true);
  expect(previewing()).toBe(true);
});

test('while previewing, reads still go but no change leaves the phone', async () => {
  setPreviewing(true);
  await api.zones('tok', 'f1');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await expect(api.renameMe('tok', 'X')).rejects.toEqual(new ApiError(PREVIEW_ONLY, 403));
  await expect(api.previewWorker('tok', 'f1', 'w1')).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('asks the API for a read-only worker login', async () => {
  fetchMock.mockResolvedValueOnce(ok(peekSession));
  expect(await api.previewWorker('gtok', 'f1', 'w9')).toEqual(peekSession);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toMatch(/\/v1\/workers\/w9\/preview$/);
  expect(init).toMatchObject({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' }) });
});

test('the outbox keeps nothing new, sends nothing and drops nothing while previewing', async () => {
  await enqueue(entry); // a real entry waiting before the preview
  setPreviewing(true);
  await expect(enqueue({ ...entry, payload: { ...entry.payload, clientId: 'b' } })).rejects.toMatchObject({ message: PREVIEW_ONLY });
  expect(await syncOutbox('peek', 'w1')).toEqual({ sent: 0, remaining: 0, needsLogin: false });
  await discard('a');
  expect((await listPending()).map((e) => e.payload.clientId)).toEqual(['a']);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('owner forms are told nothing is saved', async () => {
  setPreviewing(true);
  const token = jest.fn(async () => 'gtok');
  expect(await saveOwnerEntry(token, 'f1', { kind: 'activity', payload: entry.payload, photos: [] } as never)).toBe(PREVIEW_ONLY);
  expect(await listPending()).toEqual([]);
  expect(token).not.toHaveBeenCalled();
});

test("useSession gives a worker preview's login, and signing out of it only ends the preview", async () => {
  const end = jest.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SessionProvider>
      <PreviewSessionContext.Provider value={{ session: peekSession, end }}>{children}</PreviewSessionContext.Provider>
    </SessionProvider>
  );
  const { result } = await renderHook(() => useSession(), { wrapper });
  expect(result.current.session).toEqual(peekSession);
  await result.current.setSession(null);
  await result.current.setDevice(null);
  expect(end).toHaveBeenCalledTimes(2);
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

test("a worker preview's login stays the same between renders, so screens don't loop", async () => {
  const peek = { session: peekSession, end: jest.fn() };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SessionProvider>
      <PreviewSessionContext.Provider value={peek}>{children}</PreviewSessionContext.Provider>
    </SessionProvider>
  );
  const { result, rerender } = await renderHook(() => useSession(), { wrapper });
  const first = result.current;
  await rerender(undefined);
  expect(result.current).toBe(first);
  expect(result.current.setSession).toBe(first.setSession);
});

test("asks the API for a read-only login as one member (e.g. one Manager)", async () => {
  const answer = { token: 'mtok', expiresAt: '2999-01-01', member: { id: '7', name: 'Sita' }, role: 'manager', permissions: [], preview: true };
  fetchMock.mockResolvedValueOnce(ok(answer));
  expect(await api.previewMember('gtok', 'f1', '7')).toEqual(answer);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toMatch(/\/v1\/people\/7\/preview$/);
  expect(init).toMatchObject({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' }) });
});

test("viewing as one person never shows or overwrites the Owner's saved farm copies", async () => {
  await save(`${KEYS.reads}.tasks.f1`, ['owner task']);
  await save(`${KEYS.today}.f1`, { kg: 1 });
  await save('farmwork.records.f1', { base: 'owner' });
  expect(peekingAs()).toBeNull();
  setPeekingAs('7');
  try {
    expect(peekingAs()).toBe('7');
    expect(await load(`${KEYS.reads}.tasks.f1`)).toBeNull();
    expect(await load(`${KEYS.today}.f1`)).toBeNull();
    expect(await load('farmwork.records.f1')).toBeNull();
    await save(`${KEYS.reads}.tasks.f1`, ['sita task']);
    await save('farmwork.records.f1', { base: 'sita' });
    // Other things the phone keeps still work.
    await save(KEYS.lang, 'hi');
    expect(await load(KEYS.lang)).toBe('hi');
  } finally {
    setPeekingAs(null);
  }
  expect(await load(`${KEYS.reads}.tasks.f1`)).toEqual(['owner task']);
  expect(await load('farmwork.records.f1')).toEqual({ base: 'owner' });
});
