import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, api } from '../../src/lib/api';
import { router } from '../mocks/expo-router';
import { device, session, state } from '../mocks/session';
import Index from '../../src/app/index';
import RootLayout from '../../src/app/_layout';
import SetupScreen from '../../src/app/setup';
import LoginScreen from '../../src/app/login';
import AuthCallback from '../../src/app/auth-callback';
import StartScreen from '../../src/app/start';
import OwnerLoginScreen from '../../src/app/owner-login';
import { Platform } from 'react-native';
import { params } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { setCurrentLang } from '../../src/lib/lang';
import { PinPad } from '../../src/components/PinPad';
import { forgetPinLength } from '../../src/lib/pinLength';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { deviceSetup: jest.fn(), login: jest.fn() },
}));
const mockApi = api as unknown as { deviceSetup: jest.Mock; login: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, { ready: true, device: null, session: null });
  Object.assign(ownerState, { enabled: true, ready: true, farm: null });
  ownerState.signIn.mockResolvedValue({ kind: 'owner' });
  ownerState.finishSignIn.mockResolvedValue({ kind: 'owner' });
});

describe('start screen', () => {
  test('waits while the phone storage loads', async () => {
    state.ready = false;
    await render(<Index />);
    expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
  });

  test('routes to sign-in, PIN login or home', async () => {
    const r = await render(<Index />);
    expect(screen.getByText('redirect:/start')).toBeOnTheScreen();
    state.device = device;
    await r.rerender(<Index />);
    expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
    state.session = session;
    await r.rerender(<Index />);
    expect(screen.getByText('redirect:/home')).toBeOnTheScreen();
    state.device = null; // signed in with Google: no farm code on this phone
    await r.rerender(<Index />);
    expect(screen.getByText('redirect:/home')).toBeOnTheScreen();
  });

  test('waits for the owner sign-in to load too', async () => {
    ownerState.ready = false;
    await render(<Index />);
    expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
  });

  test('an Owner viewing as a worker goes to that worker\'s home', async () => {
    ownerState.farm = ownerFarm;
    ownerState.viewAs = { role: 'worker', session };
    try {
      await render(<Index />);
      expect(screen.getByText('redirect:/home')).toBeOnTheScreen();
    } finally {
      ownerState.viewAs = null;
    }
  });

  test('a signed-in owner goes to the owner home', async () => {
    ownerState.farm = ownerFarm;
    state.session = session;
    await render(<Index />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
  });

  test('root layout renders the navigator inside the session provider', async () => {
    await render(<RootLayout />);
    expect(screen.getByText('stack')).toBeOnTheScreen();
  });
});

describe('setup screen', () => {
  test('connects with a farm code and goes to login', async () => {
    mockApi.deviceSetup.mockResolvedValue({ farm: device.farm, workers: device.workers });
    const user = userEvent.setup();
    await render(<SetupScreen />);
    expect(screen.getByRole('button', { name: /Connect/ })).toBeDisabled();
    await user.type(screen.getByLabelText('Farm code'), ' qwvw-p8yn ');
    await user.press(screen.getByRole('button', { name: /Connect/ }));
    expect(mockApi.deviceSetup).toHaveBeenCalledWith({ joinCode: 'qwvw-p8yn' });
    expect(state.setDevice).toHaveBeenCalledWith({
      joinCode: 'qwvw-p8yn',
      farm: device.farm,
      workers: device.workers,
    });
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  test('shows the error for a wrong code', async () => {
    mockApi.deviceSetup.mockRejectedValue(new ApiError('Unknown farm code', 401));
    const user = userEvent.setup();
    await render(<SetupScreen />);
    await user.type(screen.getByLabelText('Farm code'), 'NOPE-NOPE');
    await user.press(screen.getByRole('button', { name: /Connect/ }));
    expect(await screen.findByText('Unknown farm code')).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('follows the phone language: Hindi only, or English only', async () => {
    setCurrentLang('hi');
    const { unmount } = await render(<SetupScreen />);
    expect(screen.getByText('फ़ोन सेट करें')).toBeOnTheScreen();
    expect(screen.queryByText('Set up this phone')).toBeNull();
    expect(screen.getByText(/^मालिक से मिला फ़ार्म कोड डालें/)).toBeOnTheScreen();
    await unmount();
    setCurrentLang('en');
    await render(<SetupScreen />);
    expect(screen.getByText('Set up this phone')).toBeOnTheScreen();
    expect(screen.queryByText(/^मालिक से/)).toBeNull();
    setCurrentLang('both');
  });
});

describe('one sign-in screen', () => {
  test('Google for everyone: an owner lands on the owner screens', async () => {
    await render(<StartScreen />);
    expect(screen.getByTestId('brand')).toHaveTextContent('Kovana Natural Farm');
    await userEvent.setup().press(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(ownerState.signIn).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/owner');
  });

  test('a worker with Google lands on their home, logged in', async () => {
    ownerState.signIn.mockResolvedValue({ kind: 'worker', session: { ...session, google: true } });
    await render(<StartScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(state.setSession).toHaveBeenCalledWith({ ...session, google: true });
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('a Google account in no farm is offered to set up a new farm', async () => {
    ownerState.signIn.mockResolvedValueOnce({ kind: 'new' });
    await render(<StartScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(router.replace).toHaveBeenCalledWith('/new-farm');
  });

  test('closing the Google window stays put; a failure is shown', async () => {
    ownerState.signIn.mockResolvedValueOnce(false);
    const user = userEvent.setup();
    await render(<StartScreen />);
    await user.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(router.replace).not.toHaveBeenCalled();
    ownerState.signIn.mockRejectedValueOnce(new Error("This Google account isn't linked to a farm yet"));
    await user.press(screen.getByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByText("This Google account isn't linked to a farm yet")).toBeOnTheScreen();
  });

  test('PIN sign-in below it goes straight to the names (no farm code for Kovana)', async () => {
    await render(<StartScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Sign in with PIN' }));
    expect(router.push).toHaveBeenCalledWith('/login');
  });

  test('someone already signed in on this phone skips it', async () => {
    ownerState.farm = ownerFarm;
    const r = await render(<StartScreen />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
    ownerState.farm = null;
    state.session = session;
    await r.rerender(<StartScreen />);
    expect(screen.getByText('redirect:/home')).toBeOnTheScreen();
  });

  test('without Google sign-in in the app, goes straight to the names', async () => {
    ownerState.enabled = false;
    await render(<StartScreen />);
    expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
  });

  test('the old owner sign-in address goes to the sign-in screen', async () => {
    await render(<OwnerLoginScreen />);
    expect(screen.getByText('redirect:/start')).toBeOnTheScreen();
  });

  test('setup has a Back button and a Google link', async () => {
    const user = userEvent.setup();
    await render(<SetupScreen />);
    await user.press(screen.getByRole('link', { name: /Sign in with Google instead/ }));
    expect(router.replace).toHaveBeenCalledWith('/start');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenLastCalledWith('/start');
  });

  test('the worker name screen links to Google sign-in too', async () => {
    state.device = device;
    await render(<LoginScreen />);
    await userEvent.setup().press(screen.getByRole('link', { name: /Sign in with Google instead/ }));
    expect(router.replace).toHaveBeenCalledWith('/start');
  });
});

describe('Google sign-in return page', () => {
  const os = Platform.OS;
  const onWeb = (query: Record<string, string>) => {
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    Object.assign(params, query);
    (globalThis as { window: unknown }).window = { location: { href: 'https://app/auth-callback?code=abc' } };
  };
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    for (const k of Object.keys(params)) delete params[k];
  });

  test('on web, finishes the sign-in and opens the owner screens', async () => {
    onWeb({ code: 'abc' });
    await render(<AuthCallback />);
    expect(screen.getByText('Signing you in…')).toBeOnTheScreen();
    expect(ownerState.finishSignIn).toHaveBeenCalledWith('https://app/auth-callback?code=abc');
    expect(ownerState.finishSignIn).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/owner');
  });

  test('on web, waits for the saved worker login, then a linked worker goes home', async () => {
    onWeb({ code: 'abc' });
    state.ready = false;
    state.session = session;
    ownerState.finishSignIn.mockResolvedValue({ kind: 'linked' });
    const r = await render(<AuthCallback />);
    expect(ownerState.finishSignIn).not.toHaveBeenCalled();
    state.ready = true;
    await r.rerender(<AuthCallback />);
    await new Promise((res) => setTimeout(res, 0));
    expect(state.setSession).toHaveBeenCalledWith({ ...session, google: true });
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('a linked result with no saved worker login just goes home', async () => {
    onWeb({ code: 'abc' });
    ownerState.finishSignIn.mockResolvedValue({ kind: 'linked' });
    await render(<AuthCallback />);
    await new Promise((res) => setTimeout(res, 0));
    expect(state.setSession).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('on web, shows why sign-in failed and offers to try again', async () => {
    const user = userEvent.setup();
    onWeb({ error_description: 'Access denied' });
    ownerState.finishSignIn.mockRejectedValueOnce(new Error('Access denied'));
    await render(<AuthCallback />);
    expect(await screen.findByText('Access denied')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: /Try again/ }));
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  test('anywhere else, goes to the start screen', async () => {
    params.code = 'abc'; // phones finish inside the sign-in window instead
    await render(<AuthCallback />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    expect(ownerState.finishSignIn).not.toHaveBeenCalled();
  });
});

describe('login screen', () => {
  test("without a set-up phone, loads the default farm's names with no farm code", async () => {
    mockApi.deviceSetup.mockResolvedValue({
      farm: device.farm,
      workers: device.workers,
    });
    await render(<LoginScreen />);
    expect(screen.getByText(/Loading names/)).toBeOnTheScreen();
    expect(mockApi.deviceSetup).toHaveBeenCalledWith({ farm: 'kovana' });
    await waitFor(() =>
      expect(state.setDevice).toHaveBeenCalledWith({
        farm: device.farm,
        workers: device.workers,
      }),
    );
  });

  test('leaving before the names load saves nothing and shows nothing', async () => {
    let answer: (v: unknown) => void = () => undefined;
    let refuse: (e: unknown) => void = () => undefined;
    mockApi.deviceSetup.mockReturnValueOnce(new Promise((r) => (answer = r))).mockReturnValueOnce(new Promise((_, r) => (refuse = r)));
    const first = await render(<LoginScreen />);
    await first.unmount();
    answer({ farm: device.farm, workers: device.workers });
    const second = await render(<LoginScreen />);
    await second.unmount();
    refuse(new ApiError('No internet connection', 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(state.setDevice).not.toHaveBeenCalled();
  });

  test("no signal while loading the names: shows why, tries again, or another farm's code", async () => {
    mockApi.deviceSetup.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
    mockApi.deviceSetup.mockResolvedValueOnce({
      farm: device.farm,
      workers: device.workers,
    });
    await user.press(screen.getByRole('button', { name: /Try again/ }));
    expect(state.setDevice).toHaveBeenCalledWith({
      farm: device.farm,
      workers: device.workers,
    });
    await user.press(screen.getByRole('link', { name: /Sign in with Google instead/ }));
    expect(router.replace).toHaveBeenCalledWith('/start');
    expect(screen.queryByText(/Different farm/)).not.toBeOnTheScreen();
    await user.longPress(screen.getByTestId('farm-code-hold'), {
      duration: 900,
    });
    expect(router.replace).toHaveBeenCalledWith('/setup');
  });

  test('a reload waits for the saved phone setup instead of asking for the farm code again', async () => {
    state.ready = false;
    await render(<LoginScreen />);
    expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
  });

  const tapPin = async (user: ReturnType<typeof userEvent.setup>, digits: string) => {
    for (const d of digits) await user.press(screen.getByRole('button', { name: d }));
  };

  test('pick your name, type your PIN on the pad, log in', async () => {
    state.device = { ...device, workers: [...device.workers, { id: 'w3', name: 'Mohan Lal (demo)' }] };
    mockApi.login.mockResolvedValue(session);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    expect(screen.getByText('R')).toBeOnTheScreen(); // Ramesh's initial
    expect(screen.getByText('ML')).toBeOnTheScreen(); // "(demo)" is not an initial
    expect(screen.queryByTestId('pin-dots')).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    expect(screen.getByText('Hello, Ramesh · नमस्ते, Ramesh')).toBeOnTheScreen();
    // ✓ stays off until 4 digits
    expect(screen.getByRole('button', { name: 'Log in' })).toBeDisabled();
    await tapPin(user, '569');
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Log in' })); // ignored: 2 digits
    expect(mockApi.login).not.toHaveBeenCalled();
    await tapPin(user, '78');
    expect(screen.getByLabelText('PIN, 4 digits entered')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    expect(mockApi.login).toHaveBeenCalledWith({ farm: 'kovana' }, 'w1', '5678');
    expect(state.setSession).toHaveBeenCalledWith(session);
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('next time, the last digit logs in by itself; at most 6 digits', async () => {
    state.device = device;
    await AsyncStorage.setItem('farmwork.pinLengths', JSON.stringify({ w1: 4 }));
    mockApi.login.mockResolvedValue(session);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await tapPin(user, '1234');
    expect(mockApi.login).toHaveBeenCalledWith({ farm: 'kovana' }, 'w1', '1234');
    // Sita has no saved length: 6 dots (new PINs are 6 digits), and the 6th logs in
    await user.press(screen.getByRole('link', { name: 'Not you? · आप नहीं?' }));
    await user.press(screen.getByRole('button', { name: 'Sita' }));
    expect(screen.getByTestId('pin-dots').children).toHaveLength(6);
    mockApi.login.mockReturnValueOnce(new Promise(() => undefined));
    await tapPin(user, '1234567');
    expect(mockApi.login).toHaveBeenLastCalledWith({ farm: 'kovana' }, 'w2', '123456');
    expect(mockApi.login).toHaveBeenCalledTimes(2);
  });

  test('a refused PIN of the remembered length forgets it (the PIN may now be 6 digits)', async () => {
    state.device = device;
    await AsyncStorage.setItem('farmwork.pinLengths', JSON.stringify({ w1: 4, w2: 6 }));
    mockApi.login.mockRejectedValueOnce(new ApiError('Wrong PIN — 4 tries left', 401)).mockResolvedValueOnce(session);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await tapPin(user, '1234');
    expect(await screen.findByText('Wrong PIN — 4 tries left')).toBeOnTheScreen();
    expect(JSON.parse((await AsyncStorage.getItem('farmwork.pinLengths')) as string)).toEqual({ w2: 6 });
    await tapPin(user, '123456');
    expect(mockApi.login).toHaveBeenLastCalledWith({ farm: 'kovana' }, 'w1', '123456');
  });

  test('no signal keeps the remembered length; forgetting with nothing saved is fine', async () => {
    state.device = device;
    await AsyncStorage.setItem('farmwork.pinLengths', JSON.stringify({ w1: 4 }));
    mockApi.login.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await tapPin(user, '1234');
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
    expect(JSON.parse((await AsyncStorage.getItem('farmwork.pinLengths')) as string)).toEqual({ w1: 4 });
    await AsyncStorage.clear();
    await forgetPinLength('w1');
    expect(JSON.parse((await AsyncStorage.getItem('farmwork.pinLengths')) as string)).toEqual({});
  });

  test('the pad takes no 7th digit', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    await render(<PinPad value="123456" onChange={onChange} onDone={jest.fn()} />);
    await user.press(screen.getByRole('button', { name: '7' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a wrong PIN shows the message and clears the PIN', async () => {
    state.device = device;
    mockApi.login.mockRejectedValue(new ApiError('Wrong PIN — 4 tries left', 401));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Sita' }));
    await tapPin(user, '1111');
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Wrong PIN — 4 tries left')).toBeOnTheScreen();
    expect(screen.getByLabelText('PIN, 0 digits entered')).toBeOnTheScreen();
    // going back to the names clears the message
    await user.press(screen.getByRole('link', { name: 'Not you? · आप नहीं?' }));
    expect(screen.queryByText('Wrong PIN — 4 tries left')).not.toBeOnTheScreen();
  });

  test('keys do nothing while logging in', async () => {
    state.device = device;
    let finish: (v: unknown) => void = () => undefined;
    mockApi.login.mockReturnValue(new Promise((r) => (finish = r)));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await tapPin(user, '1234');
    await user.press(screen.getByRole('button', { name: 'Log in' }));
    await user.press(screen.getByRole('button', { name: '5' }));
    expect(screen.getByLabelText('PIN, 4 digits entered')).toBeOnTheScreen();
    finish(session);
    await screen.findByLabelText('PIN, 0 digits entered');
  });

  test('refresh names, and handle refresh errors', async () => {
    state.device = { ...device, workers: [] };
    const user = userEvent.setup();
    await render(<LoginScreen />);
    expect(screen.getByText(/No workers yet/)).toBeOnTheScreen();
    mockApi.deviceSetup.mockResolvedValueOnce({ farm: device.farm, workers: device.workers });
    await user.press(screen.getByRole('link', { name: /Refresh names/ }));
    expect(state.setDevice).toHaveBeenCalledWith({ joinCode: 'QWVW-P8YN', farm: device.farm, workers: device.workers });
    mockApi.deviceSetup.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    await user.press(screen.getByRole('link', { name: /Refresh names/ }));
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
  });

  test('no visible other-farm option; pressing and holding "Tap your name" opens the farm code (App Review demo)', async () => {
    state.device = device;
    await render(<LoginScreen />);
    expect(screen.queryByText(/Different farm|another farm/)).not.toBeOnTheScreen();
    await userEvent.setup().longPress(screen.getByTestId('farm-code-hold'), { duration: 900 });
    expect(state.setDevice).toHaveBeenCalledWith(null);
    expect(router.replace).toHaveBeenCalledWith('/setup');
  });
});
