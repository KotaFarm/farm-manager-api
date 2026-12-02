import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { api } from '../../src/lib/api';
import { SessionProvider, useSession } from '../../src/lib/session';
import { KEYS, load } from '../../src/lib/storage';
import { useCatalog } from '../../src/lib/useCatalog';

jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { zones: jest.fn(), activityTypes: jest.fn(), crops: jest.fn(), renewLogin: jest.fn() },
}));
const mockApi = api as unknown as { zones: jest.Mock; activityTypes: jest.Mock; crops: jest.Mock; renewLogin: jest.Mock };

const farm = { id: 'f1', name: 'Kovana', slug: 'kovana' };
const device = { joinCode: 'ABCD', farm, workers: [] };
const session = (expiresAt: string) => ({ token: 't', expiresAt, worker: { id: 'w1', name: 'R' }, farm });
const wrapper = ({ children }: { children: ReactNode }) => <SessionProvider>{children}</SessionProvider>;

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.zones.mockReset();
  mockApi.activityTypes.mockReset();
  mockApi.renewLogin.mockReset();
});

describe('SessionProvider', () => {
  test('starts empty, then saves and clears device and session', async () => {
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.device).toBeNull();
    expect(result.current.session).toBeNull();

    const s = session('2999-01-01T00:00:00Z');
    await act(() => result.current.setDevice(device));
    await act(() => result.current.setSession(s));
    expect(result.current.device).toEqual(device);
    expect(await load(KEYS.session)).toEqual(s);

    await act(() => result.current.setSession(null));
    await act(() => result.current.setDevice(null));
    expect(result.current.session).toBeNull();
    expect(await load(KEYS.device)).toBeNull();
  });

  test('restores what was saved, but not an expired login', async () => {
    await AsyncStorage.setItem(KEYS.device, JSON.stringify(device));
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(session('2000-01-01T00:00:00Z')));
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.device).toEqual(device);
    expect(result.current.session).toBeNull();
  });

  test('restores a valid login', async () => {
    const s = session('2999-01-01T00:00:00Z');
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(s));
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.session).toEqual(s));
  });

  test('a login used for a while is renewed in the background, so the worker stays signed in', async () => {
    const old = { ...session(new Date(Date.now() + 5 * 86_400_000).toISOString()), google: true };
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(old));
    const fresh = { ...session('2999-01-01T00:00:00Z'), token: 't2', permissions: ['field:read'] };
    mockApi.renewLogin.mockResolvedValue(fresh);
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(result.current.session?.token).toBe('t2'));
    expect(mockApi.renewLogin).toHaveBeenCalledWith('t');
    expect(result.current.session).toEqual({ ...fresh, google: true });
    expect(await load(KEYS.session)).toEqual({ ...fresh, google: true });
  });

  test('a fresh login is not renewed; with no signal the old one is kept', async () => {
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(session('2999-01-01T00:00:00Z')));
    const first = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    expect(mockApi.renewLogin).not.toHaveBeenCalled();
    await first.unmount();

    const old = session(new Date(Date.now() + 86_400_000).toISOString());
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(old));
    mockApi.renewLogin.mockRejectedValue(new Error('offline'));
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(mockApi.renewLogin).toHaveBeenCalled());
    expect(result.current.session).toEqual(old);
  });

  test('a renewal that lands after someone switched worker is dropped', async () => {
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(session(new Date(Date.now() + 86_400_000).toISOString())));
    let answer: (v: unknown) => void = () => undefined;
    mockApi.renewLogin.mockReturnValue(new Promise((r) => (answer = r)));
    const { result } = await renderHook(() => useSession(), { wrapper });
    await waitFor(() => expect(mockApi.renewLogin).toHaveBeenCalled());
    const other = { ...session('2999-01-01T00:00:00Z'), token: 'other' };
    await act(() => result.current.setSession(other));
    await act(async () => answer({ ...session('2999-01-01T00:00:00Z'), token: 't2' }));
    expect(result.current.session).toEqual(other);
    expect(await load(KEYS.session)).toEqual(other);
  });

  test('useSession outside the provider is a programming error', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(renderHook(() => useSession())).rejects.toThrow('inside <SessionProvider>');
  });
});

describe('useCatalog', () => {
  const zones = [{ id: '7', name: 'Okra Field', crop: null }];
  const types = [{ id: '2', name: 'Weeding', localName: 'निराई', icon: 'weeding' }];
  const crops = [{ id: '17', name: 'Okra', localName: 'भिंडी' }];
  beforeEach(() => mockApi.crops.mockResolvedValue(crops));

  test('loads from the server and saves a copy', async () => {
    mockApi.zones.mockResolvedValue(zones);
    mockApi.activityTypes.mockResolvedValue(types);
    const { result } = await renderHook(() => useCatalog('tok'));
    await waitFor(() => expect(result.current.catalog).toEqual({ zones, activityTypes: types, crops }));
    expect(await load(KEYS.catalog)).toEqual({ zones, activityTypes: types, crops });
    expect(result.current.error).toBeNull();
  });

  test('offline: shows the saved copy and the error', async () => {
    await AsyncStorage.setItem(KEYS.catalog, JSON.stringify({ zones, activityTypes: types }));
    mockApi.zones.mockRejectedValue(new Error('No internet connection'));
    mockApi.activityTypes.mockResolvedValue(types);
    const { result } = await renderHook(() => useCatalog('tok'));
    await waitFor(() => expect(result.current.error).toBe('No internet connection'));
    // A copy saved before harvests existed has no crops yet.
    expect(result.current.catalog).toEqual({ zones, activityTypes: types, crops: [] });
  });

  test('a fresh server copy wins over the saved one', async () => {
    await AsyncStorage.setItem(KEYS.catalog, JSON.stringify({ zones: [], activityTypes: [], crops: [] }));
    let resolveZones!: (z: unknown) => void;
    mockApi.zones.mockReturnValue(new Promise((r) => (resolveZones = r)));
    mockApi.activityTypes.mockResolvedValue(types);
    const { result } = await renderHook(() => useCatalog('tok'));
    await waitFor(() => expect(result.current.catalog).toEqual({ zones: [], activityTypes: [], crops: [] }));
    await act(async () => resolveZones(zones));
    await waitFor(() => expect(result.current.catalog?.zones).toEqual(zones));
  });

  test('a crops failure does not stop zones and activity types', async () => {
    mockApi.zones.mockResolvedValue(zones);
    mockApi.activityTypes.mockResolvedValue(types);
    mockApi.crops.mockRejectedValue(new Error('500'));
    const { result } = await renderHook(() => useCatalog('tok'));
    await waitFor(() => expect(result.current.catalog).toEqual({ zones, activityTypes: types, crops: [] }));
    expect(result.current.error).toBeNull();
  });

  test('does nothing without a login', async () => {
    const { result } = await renderHook(() => useCatalog(undefined));
    await act(() => result.current.refresh());
    expect(mockApi.zones).not.toHaveBeenCalled();
    expect(result.current.catalog).toBeNull();
  });
});
