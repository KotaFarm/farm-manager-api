import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { ReactNode } from 'react';
import { ApiError, api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { NOT_AN_OWNER, OwnerProvider, firstName, useOwner } from '../../src/lib/owner';
import { PREVIEW_ONLY, PreviewSessionContext, peekingAs, previewing, setPreviewing } from '../../src/lib/preview';
import { useContext } from 'react';
import * as sb from '../../src/lib/supabase';

const mockFlags = { enabled: true };
jest.mock('../../src/lib/supabase', () => ({
  get ownerSignInEnabled() {
    return mockFlags.enabled;
  },
  signInWithGoogle: jest.fn(),
  finishGoogleSignIn: jest.fn(),
  ownerAccessToken: jest.fn(),
  ownerName: jest.fn(),
  signOutOwner: jest.fn(),
  autoRefresh: jest.fn(),
}));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { myFarms: jest.fn(), recordLogin: jest.fn(), workerGoogleLogin: jest.fn(), linkGoogle: jest.fn(), previewWorker: jest.fn(), previewMember: jest.fn() },
}));

const mocked = sb as unknown as {
  signInWithGoogle: jest.Mock;
  finishGoogleSignIn: jest.Mock;
  ownerAccessToken: jest.Mock;
  ownerName: jest.Mock;
  signOutOwner: jest.Mock;
  autoRefresh: jest.Mock;
};
const kovana = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', role: 'owner' };
const myFarms = api.myFarms as jest.Mock;
const recordLogin = api.recordLogin as jest.Mock;
const workerGoogleLogin = api.workerGoogleLogin as jest.Mock;
const linkGoogle = api.linkGoogle as jest.Mock;
const previewWorker = api.previewWorker as jest.Mock;
const previewMember = api.previewMember as jest.Mock;
const workerSession = { token: 'wtok', expiresAt: '2099-01-01', worker: { id: 'w1', name: 'Ramesh' }, farm: kovana };

const wrapper = ({ children }: { children: ReactNode }) => <OwnerProvider>{children}</OwnerProvider>;

async function mount() {
  const hook = await renderHook(() => useOwner(), { wrapper });
  return hook;
}

let appStateListener: (state: string) => void;
const removeListener = jest.fn();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: string) => void;
    return { remove: removeListener } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  mockFlags.enabled = true;
  [mocked.signInWithGoogle, mocked.finishGoogleSignIn, mocked.ownerAccessToken, mocked.signOutOwner, myFarms, recordLogin, workerGoogleLogin, linkGoogle, previewWorker, previewMember, mocked.autoRefresh].forEach((f) =>
    f.mockReset(),
  );
  recordLogin.mockResolvedValue(undefined);
  workerGoogleLogin.mockRejectedValue(new ApiError('not a worker', 403));
  // Offline by default: a restored sign-in keeps the saved farm.
  myFarms.mockRejectedValue(new ApiError('No internet connection', 0));
  mocked.ownerName.mockReset().mockResolvedValue('Gagan Mani');
});

test('without Supabase settings, owner sign-in is off and ready at once', async () => {
  mockFlags.enabled = false;
  const { result } = await mount();
  expect(result.current).toMatchObject({ enabled: false, ready: true, farm: null });
  expect(mocked.ownerAccessToken).not.toHaveBeenCalled();
});

test('restores a saved owner sign-in when the Google session is still there', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  const { result } = await mount();
  expect(result.current.ready).toBe(true);
  expect(result.current.farm).toEqual(kovana);
  expect(result.current.name).toBe('Gagan Mani');
});

test('after restoring, picks up role changes an Owner made', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  const fresh = { ...kovana, role: 'manager', permissions: ['work:write'] };
  myFarms.mockResolvedValue([{ ...kovana, id: 'f2' }, fresh]);
  const { result } = await mount();
  expect(result.current.farm).toEqual(fresh);
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.ownerFarm)) as string)).toEqual(fresh);
});

test('after restoring, leaves owner mode if access to the farm was removed', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  myFarms.mockResolvedValue([{ ...kovana, role: 'worker' }]);
  const { result } = await mount();
  expect(result.current.farm).toBeNull();
  expect(await AsyncStorage.getItem(KEYS.ownerFarm)).toBeNull();
});

test('opens at once with the saved farm and name, before checking Google', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  await AsyncStorage.setItem(KEYS.ownerName, JSON.stringify('Gagan'));
  mocked.ownerAccessToken.mockReturnValue(new Promise(() => undefined)); // slow network
  const { result } = await mount();
  expect(result.current).toMatchObject({ ready: true, farm: kovana, name: 'Gagan' });
});

test('no signal to refresh Google never signs the owner out', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await mount();
  expect(result.current.farm).toEqual(kovana);
  await expect(result.current.token()).rejects.toMatchObject({ status: 0 });
  expect(result.current.farm).toEqual(kovana);
  expect(await AsyncStorage.getItem(KEYS.ownerFarm)).not.toBeNull();
  expect(myFarms).not.toHaveBeenCalled();
});

test('keeps the last known name when Google gives none', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  await AsyncStorage.setItem(KEYS.ownerName, JSON.stringify('Gagan'));
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  mocked.ownerName.mockResolvedValue(null);
  const { result } = await mount();
  expect(result.current.name).toBe('Gagan');
});

test('forgets the saved farm when the Google session is gone', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockResolvedValue(null);
  const { result } = await mount();
  expect(result.current.ready).toBe(true);
  expect(result.current.farm).toBeNull();
  expect(await AsyncStorage.getItem(KEYS.ownerFarm)).toBeNull();
});

test('nothing saved: signed out', async () => {
  const { result } = await mount();
  expect(result.current).toMatchObject({ enabled: true, ready: true, farm: null });
});

test('refreshes the Google session only while the app is open', async () => {
  const { unmount } = await mount();
  appStateListener('active');
  appStateListener('background');
  expect(mocked.autoRefresh.mock.calls).toEqual([[true], [false]]);
  await unmount();
  expect(removeListener).toHaveBeenCalled();
});

test('an Admin (office) signs in to the owner screens too', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  const office = { ...kovana, role: 'office' };
  myFarms.mockResolvedValue([office]);
  const { result } = await mount();
  let ok: unknown = false;
  await act(async () => {
    ok = await result.current.signIn();
  });
  expect(ok).toEqual({ kind: 'owner' });
  expect(result.current.farm).toEqual(office);
});

test('signs in and keeps the first farm they manage', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  myFarms.mockResolvedValue([{ ...kovana, id: 'f0', role: 'worker' }, kovana]);
  const { result } = await mount();
  let ok: unknown = false;
  await act(async () => {
    ok = await result.current.signIn();
  });
  expect(ok).toEqual({ kind: 'owner' });
  expect(recordLogin).toHaveBeenCalledWith('gtok');
  expect(myFarms).toHaveBeenCalledWith('gtok');
  expect(result.current.farm).toEqual(kovana);
  expect(result.current.name).toBe('Gagan Mani');
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.ownerFarm)) as string)).toEqual(kovana);
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.ownerName)) as string)).toBe('Gagan Mani');
});

test('on web, finishes the sign-in when Google sends the page back', async () => {
  mocked.finishGoogleSignIn.mockResolvedValue(undefined);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  myFarms.mockResolvedValue([kovana]);
  const { result } = await mount();
  await act(async () => {
    await result.current.finishSignIn('https://app/auth-callback?code=abc');
  });
  expect(mocked.finishGoogleSignIn).toHaveBeenCalledWith('https://app/auth-callback?code=abc');
  expect(recordLogin).toHaveBeenCalledWith('gtok');
  expect(result.current.farm).toEqual(kovana);
});

test('closing the Google window changes nothing', async () => {
  mocked.signInWithGoogle.mockResolvedValue(false);
  const { result } = await mount();
  let ok: unknown = true;
  await act(async () => {
    ok = await result.current.signIn();
  });
  expect(ok).toBe(false);
  expect(myFarms).not.toHaveBeenCalled();
});

test('a Google account in no farm keeps its sign-in and is offered a new farm', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  myFarms.mockResolvedValue([]);
  const { result } = await mount();
  let res: unknown;
  await act(async () => {
    res = await result.current.signIn();
  });
  expect(res).toEqual({ kind: 'new' });
  expect(mocked.signOutOwner).not.toHaveBeenCalled();
  expect(result.current.farm).toBeNull();
  expect(NOT_AN_OWNER).toMatch(/Set it up here/);
});

test('a Google account with no invite (403) and no worker is offered a new farm too', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  recordLogin.mockRejectedValue(new ApiError('not invited', 403));
  const { result } = await mount();
  let res: unknown;
  await act(async () => {
    res = await result.current.signIn();
  });
  expect(res).toEqual({ kind: 'new' });
  expect(myFarms).not.toHaveBeenCalled();
  expect(mocked.signOutOwner).not.toHaveBeenCalled();
});

test('adopt opens a farm just set up and keeps it on the phone', async () => {
  const { result } = await mount();
  await act(async () => {
    await result.current.adopt(kovana);
  });
  expect(result.current.farm).toEqual(kovana);
  expect(result.current.name).toBe('Gagan Mani');
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.ownerFarm)) as string)).toEqual(kovana);
});

test('a worker linked to this Google account gets their worker login, not owner mode', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  recordLogin.mockRejectedValue(new ApiError('not invited', 403));
  workerGoogleLogin.mockResolvedValue(workerSession);
  const { result } = await mount();
  let res: unknown;
  await act(async () => {
    res = await result.current.signIn();
  });
  expect(res).toEqual({ kind: 'worker', session: { ...workerSession, google: true } });
  expect(workerGoogleLogin).toHaveBeenCalledWith('gtok');
  expect(mocked.signOutOwner).toHaveBeenCalled(); // workers keep only their worker login
  expect(result.current.farm).toBeNull();
});

test('other errors from the worker sign-in are passed on', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  myFarms.mockResolvedValue([]);
  workerGoogleLogin.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await mount();
  await act(async () => {
    await expect(result.current.signIn()).rejects.toThrow('No internet connection');
  });
  expect(mocked.signOutOwner).toHaveBeenCalled();
});

test('Link Google: links the worker, then drops the Google session', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  linkGoogle.mockResolvedValue({});
  const { result } = await mount();
  let res: unknown;
  await act(async () => {
    res = await result.current.linkGoogle('wtok');
  });
  expect(res).toEqual({ kind: 'linked' });
  expect(linkGoogle).toHaveBeenCalledWith('gtok', 'wtok');
  expect(recordLogin).not.toHaveBeenCalled();
  expect(mocked.signOutOwner).toHaveBeenCalled();
  expect(await AsyncStorage.getItem(KEYS.linkGoogle)).toBeNull();
});

test('Link Google: closing the window forgets the trip; a failed link still signs out of Google', async () => {
  mocked.signInWithGoogle.mockResolvedValueOnce(false);
  const { result } = await mount();
  let res: unknown = true;
  await act(async () => {
    res = await result.current.linkGoogle('wtok');
  });
  expect(res).toBe(false);
  expect(await AsyncStorage.getItem(KEYS.linkGoogle)).toBeNull();

  mocked.signInWithGoogle.mockResolvedValueOnce(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  linkGoogle.mockRejectedValue(new ApiError('This Google account is already linked to another worker', 409));
  await act(async () => {
    await expect(result.current.linkGoogle('wtok')).rejects.toThrow(/already linked/);
  });
  expect(mocked.signOutOwner).toHaveBeenCalled();
});

test('on web, Link Google finishes when Google sends the page back', async () => {
  await AsyncStorage.setItem(KEYS.linkGoogle, JSON.stringify('wtok'));
  mocked.finishGoogleSignIn.mockResolvedValue(undefined);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  linkGoogle.mockResolvedValue({});
  const { result } = await mount();
  let res: unknown;
  await act(async () => {
    res = await result.current.finishSignIn('https://app/auth-callback?code=abc');
  });
  expect(res).toEqual({ kind: 'linked' });
  expect(linkGoogle).toHaveBeenCalledWith('gtok', 'wtok');
});

test('other errors while recording the sign-in are passed on', async () => {
  mocked.signInWithGoogle.mockResolvedValue(true);
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  recordLogin.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await mount();
  await act(async () => {
    await expect(result.current.signIn()).rejects.toThrow('No internet connection');
  });
  expect(myFarms).not.toHaveBeenCalled();
});

test('token() gives a fresh token, or signs out when the session is gone', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  const { result } = await mount();
  expect(await result.current.token()).toBe('gtok');
  mocked.ownerAccessToken.mockResolvedValue(null);
  await act(async () => {
    await expect(result.current.token()).rejects.toMatchObject({ status: 401 });
  });
  expect(result.current.farm).toBeNull();
});

test('signOut clears the Google session, the saved farm and saved farm data', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  await AsyncStorage.setItem(`${KEYS.reads}.harvests.f1`, '[]');
  mocked.ownerAccessToken.mockResolvedValue('gtok');
  const { result } = await mount();
  await act(async () => {
    await result.current.signOut();
  });
  expect(mocked.signOutOwner).toHaveBeenCalled();
  expect(result.current.farm).toBeNull();
  expect(result.current.name).toBeNull();
  expect(await AsyncStorage.getItem(KEYS.ownerFarm)).toBeNull();
  expect(await AsyncStorage.getItem(`${KEYS.reads}.harvests.f1`)).toBeNull();
});

test('signOut stops notifications to this phone first, and still signs out with no signal', async () => {
  await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(kovana));
  await AsyncStorage.setItem(KEYS.push, JSON.stringify({ token: 'ExponentPushToken[p]', harvests: true, sales: true }));
  mocked.ownerAccessToken.mockResolvedValueOnce('gtok').mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await mount();
  await act(async () => {
    await result.current.signOut();
  });
  expect(mocked.signOutOwner).toHaveBeenCalled();
  expect(await AsyncStorage.getItem(KEYS.push)).toBeNull();
  expect(result.current.farm).toBeNull();
});

test('firstName picks the first word of a full name', () => {
  expect(firstName('  Gagan   Mani ')).toBe('Gagan');
  expect(firstName('Gagan')).toBe('Gagan');
});

test('useOwner outside the provider is a programming error', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(renderHook(() => useOwner())).rejects.toThrow('inside <OwnerProvider>');
});

describe('View as (Owner previews another role)', () => {
  const peek = { ...workerSession, token: 'peek', expiresAt: '2999-01-01T00:00:00Z', preview: true };
  async function signedIn(farm = kovana) {
    await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(farm));
    mocked.ownerAccessToken.mockResolvedValue('gtok');
    myFarms.mockResolvedValue([farm]);
    return renderHook(() => ({ owner: useOwner(), peek: useContext(PreviewSessionContext) }), { wrapper });
  }
  afterEach(() => setPreviewing(false));

  test('an Owner sees the screens as a Manager, Admin or Viewer; their own role and saved farm stay', async () => {
    const { result } = await signedIn();
    expect(result.current.owner).toMatchObject({ canViewAs: true, viewAs: null, realRole: 'owner' });
    for (const role of ['manager', 'office', 'viewer'] as const) {
      await act(async () => result.current.owner.viewAsRole(role));
      expect(result.current.owner.farm).toMatchObject({ id: 'f1', role });
      expect(result.current.owner).toMatchObject({ viewAs: { role }, realRole: 'owner' });
      expect(previewing()).toBe(true);
    }
    expect(JSON.parse((await AsyncStorage.getItem(KEYS.ownerFarm)) as string)).toEqual(kovana);
    expect(result.current.peek).toBeNull();
    await act(async () => result.current.owner.stopViewAs());
    expect(result.current.owner.farm).toEqual(kovana);
    expect(previewing()).toBe(false);
  });

  test('only an Owner can (a Manager, or nobody signed in, gets nothing)', async () => {
    const { result } = await signedIn({ ...kovana, role: 'manager' });
    expect(result.current.owner.canViewAs).toBe(false);
    await act(async () => result.current.owner.viewAsRole('viewer'));
    await act(async () => result.current.owner.viewAsWorker('w1'));
    expect(result.current.owner.viewAs).toBeNull();
    expect(previewWorker).not.toHaveBeenCalled();
    expect(previewing()).toBe(false);
  });

  test('nobody signed in: nothing to preview', async () => {
    const { result } = await mount();
    expect(result.current).toMatchObject({ canViewAs: false, realRole: null });
    await act(async () => result.current.viewAsWorker('w1'));
    expect(previewWorker).not.toHaveBeenCalled();
  });

  test('as a worker: a read-only login from the API, given to the worker screens', async () => {
    previewWorker.mockResolvedValue(peek);
    const { result } = await signedIn();
    await act(async () => result.current.owner.viewAsRole('manager'));
    // Switching from another preview still reaches the API for the login.
    previewWorker.mockImplementationOnce(async () => {
      expect(previewing()).toBe(false);
      return peek;
    });
    await act(async () => result.current.owner.viewAsWorker('w1'));
    expect(previewWorker).toHaveBeenCalledWith('gtok', 'f1', 'w1');
    expect(result.current.owner.viewAs).toEqual({ role: 'worker', session: peek });
    expect(result.current.owner.farm).toEqual(kovana);
    expect(result.current.peek?.session).toEqual(peek);
    expect(previewing()).toBe(true);
    await act(async () => result.current.peek?.end());
    expect(result.current.owner.viewAs).toBeNull();
  });

  test('a refused worker preview leaves things as they were', async () => {
    previewWorker.mockRejectedValue(new ApiError('Worker not found', 404));
    const { result } = await signedIn();
    await act(async () => result.current.owner.viewAsRole('viewer'));
    await act(async () => {
      await expect(result.current.owner.viewAsWorker('gone')).rejects.toThrow('Worker not found');
    });
    expect(result.current.owner.viewAs).toEqual({ role: 'viewer' });
    expect(previewing()).toBe(true);
  });

  test("the worker preview ends when its login does", async () => {
    jest.useFakeTimers();
    try {
      previewWorker.mockResolvedValue({ ...peek, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      const { result } = await signedIn();
      await act(async () => result.current.owner.viewAsWorker('w1'));
      expect(result.current.owner.viewAs?.role).toBe('worker');
      await act(async () => {
        jest.advanceTimersByTime(60_001);
      });
      expect(result.current.owner.viewAs).toBeNull();
      expect(previewing()).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  test('as one Manager: their read-only login answers every screen; the Owner\'s own login stays for View as', async () => {
    const sita = { token: 'mtok', expiresAt: '2999-01-01T00:00:00Z', member: { id: '7', name: 'Sita' }, role: 'manager', permissions: [], preview: true };
    previewMember.mockImplementation(async () => {
      expect(previewing()).toBe(false); // the one call that isn't a read
      return sita;
    });
    const { result } = await signedIn();
    await act(async () => result.current.owner.viewAsRole('viewer'));
    await act(async () => result.current.owner.viewAsPerson('7'));
    expect(previewMember).toHaveBeenCalledWith('gtok', 'f1', '7');
    expect(result.current.owner.viewAs).toEqual({
      role: 'manager',
      person: { id: '7', name: 'Sita', token: 'mtok', expiresAt: '2999-01-01T00:00:00Z' },
    });
    expect(result.current.owner.farm).toMatchObject({ id: 'f1', role: 'manager' });
    expect(result.current.owner.realRole).toBe('owner');
    expect(await result.current.owner.token()).toBe('mtok');
    expect(await result.current.owner.ownToken()).toBe('gtok');
    expect(result.current.peek).toBeNull();
    expect(previewing()).toBe(true);
    expect(peekingAs()).toBe('7');
    // Switching back to the generic Manager (the default) uses the Owner's login again.
    await act(async () => result.current.owner.viewAsRole('manager'));
    expect(await result.current.owner.token()).toBe('gtok');
    expect(peekingAs()).toBeNull();
    await act(async () => result.current.owner.viewAsPerson('7'));
    await act(async () => result.current.owner.stopViewAs());
    expect(peekingAs()).toBeNull();
    expect(await result.current.owner.token()).toBe('gtok');
  });

  test('one-person preview: refused leaves things as they were, only Owners, and it ends with its login', async () => {
    previewMember.mockRejectedValueOnce(new ApiError('Person not found', 404));
    const { result } = await signedIn();
    await act(async () => {
      await expect(result.current.owner.viewAsPerson('9')).rejects.toThrow('Person not found');
    });
    expect(result.current.owner.viewAs).toBeNull();
    expect(previewing()).toBe(false);
    jest.useFakeTimers();
    try {
      previewMember.mockResolvedValue({ token: 'mtok', expiresAt: new Date(Date.now() + 60_000).toISOString(), member: { id: '7', name: 'Sita' }, role: 'manager', permissions: [], preview: true });
      await act(async () => result.current.owner.viewAsPerson('7'));
      expect(result.current.owner.viewAs?.role).toBe('manager');
      await act(async () => {
        jest.advanceTimersByTime(60_001);
      });
      expect(result.current.owner.viewAs).toBeNull();
      expect(peekingAs()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test('a Manager, or nobody, can\'t view as one person', async () => {
    const { result } = await signedIn({ ...kovana, role: 'manager' });
    await act(async () => result.current.owner.viewAsPerson('7'));
    expect(previewMember).not.toHaveBeenCalled();
    const none = await mount();
    await act(async () => none.result.current.viewAsPerson('7'));
    expect(previewMember).not.toHaveBeenCalled();
  });

  test('Link Google is refused while previewing, and signing out ends the preview', async () => {
    const { result } = await signedIn();
    await act(async () => result.current.owner.viewAsRole('manager'));
    await expect(result.current.owner.linkGoogle('wtok')).rejects.toThrow(PREVIEW_ONLY);
    expect(mocked.signInWithGoogle).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.owner.signOut();
    });
    expect(result.current.owner.viewAs).toBeNull();
    expect(previewing()).toBe(false);
  });
});
