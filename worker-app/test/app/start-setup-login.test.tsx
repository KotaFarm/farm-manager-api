import { render, screen, userEvent } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { router } from '../mocks/expo-router';
import { device, session, state } from '../mocks/session';
import Index from '../../src/app/index';
import RootLayout from '../../src/app/_layout';
import SetupScreen from '../../src/app/setup';
import LoginScreen from '../../src/app/login';
import AuthCallback from '../../src/app/auth-callback';
import * as WebBrowser from 'expo-web-browser';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn(() => ({ type: 'failed', message: '' })) }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { deviceSetup: jest.fn(), login: jest.fn() },
}));
const mockApi = api as unknown as { deviceSetup: jest.Mock; login: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, { ready: true, device: null, session: null });
  Object.assign(ownerState, { enabled: true, ready: true, farm: null });
  ownerState.signIn.mockResolvedValue(true);
});

describe('start screen', () => {
  test('waits while the phone storage loads', async () => {
    state.ready = false;
    await render(<Index />);
    expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
  });

  test('routes to setup, login or home', async () => {
    const r = await render(<Index />);
    expect(screen.getByText('redirect:/setup')).toBeOnTheScreen();
    state.device = device;
    await r.rerender(<Index />);
    expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
    state.session = session;
    await r.rerender(<Index />);
    expect(screen.getByText('redirect:/home')).toBeOnTheScreen();
  });

  test('waits for the owner sign-in to load too', async () => {
    ownerState.ready = false;
    await render(<Index />);
    expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
  });

  test('a signed-in owner goes to the Workers screen', async () => {
    ownerState.farm = ownerFarm;
    state.session = session;
    await render(<Index />);
    expect(screen.getByText('redirect:/workers')).toBeOnTheScreen();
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
    expect(mockApi.deviceSetup).toHaveBeenCalledWith('qwvw-p8yn');
    expect(state.setDevice).toHaveBeenCalledWith({ joinCode: 'qwvw-p8yn', farm: device.farm, workers: device.workers });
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
});

describe('owner sign-in on the setup screen', () => {
  test('signs in with Google and opens Workers', async () => {
    const user = userEvent.setup();
    await render(<SetupScreen />);
    await user.press(screen.getByRole('button', { name: 'Owner sign in with Google' }));
    expect(ownerState.signIn).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/workers');
  });

  test('stays put if the Google window was closed', async () => {
    ownerState.signIn.mockResolvedValue(false);
    const user = userEvent.setup();
    await render(<SetupScreen />);
    await user.press(screen.getByRole('button', { name: 'Owner sign in with Google' }));
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('shows why sign-in failed', async () => {
    ownerState.signIn.mockRejectedValue(new Error("This Google account isn't an owner"));
    const user = userEvent.setup();
    await render(<SetupScreen />);
    await user.press(screen.getByRole('button', { name: 'Owner sign in with Google' }));
    expect(await screen.findByText("This Google account isn't an owner")).toBeOnTheScreen();
  });

  test('is hidden when the app has no Supabase settings', async () => {
    ownerState.enabled = false;
    await render(<SetupScreen />);
    expect(screen.queryByRole('button', { name: 'Owner sign in with Google' })).not.toBeOnTheScreen();
  });
});

describe('Google sign-in return page', () => {
  test('in the web popup, hands over and says so', async () => {
    (WebBrowser.maybeCompleteAuthSession as jest.Mock).mockReturnValueOnce({ type: 'success', message: '' });
    await render(<AuthCallback />);
    expect(screen.getByText('Signed in. You can close this window.')).toBeOnTheScreen();
  });

  test('anywhere else, goes to the start screen', async () => {
    await render(<AuthCallback />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });
});

describe('login screen', () => {
  test('without a set-up phone, goes back to setup', async () => {
    await render(<LoginScreen />);
    expect(screen.getByText('redirect:/setup')).toBeOnTheScreen();
  });

  test('pick your name, type your PIN, log in', async () => {
    state.device = device;
    mockApi.login.mockResolvedValue(session);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    expect(screen.queryByLabelText('PIN')).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    expect(screen.getByRole('button', { name: 'Ramesh' })).toBeSelected();
    await user.type(screen.getByLabelText('PIN'), '56a78');
    expect(screen.getByLabelText('PIN')).toHaveDisplayValue('5678');
    await user.press(screen.getByRole('button', { name: /Log in/ }));
    expect(mockApi.login).toHaveBeenCalledWith('QWVW-P8YN', 'w1', '5678');
    expect(state.setSession).toHaveBeenCalledWith(session);
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('a wrong PIN shows the message and clears the PIN', async () => {
    state.device = device;
    mockApi.login.mockRejectedValue(new ApiError('Wrong PIN — 4 tries left', 401));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Sita' }));
    await user.type(screen.getByLabelText('PIN'), '1111');
    await user.press(screen.getByRole('button', { name: /Log in/ }));
    expect(await screen.findByText('Wrong PIN — 4 tries left')).toBeOnTheScreen();
    expect(screen.getByLabelText('PIN')).toHaveDisplayValue('');
    // choosing a name again clears the message
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    expect(screen.queryByText('Wrong PIN — 4 tries left')).not.toBeOnTheScreen();
  });

  test('refresh names, and handle refresh errors', async () => {
    state.device = { ...device, workers: [] };
    const user = userEvent.setup();
    await render(<LoginScreen />);
    expect(screen.getByText(/No workers yet/)).toBeOnTheScreen();
    mockApi.deviceSetup.mockResolvedValueOnce({ farm: device.farm, workers: device.workers });
    await user.press(screen.getByRole('button', { name: 'Refresh names' }));
    expect(state.setDevice).toHaveBeenCalledWith({ joinCode: 'QWVW-P8YN', farm: device.farm, workers: device.workers });
    mockApi.deviceSetup.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    await user.press(screen.getByRole('button', { name: 'Refresh names' }));
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
  });

  test('use another farm code', async () => {
    state.device = device;
    await render(<LoginScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Use another farm code' }));
    expect(state.setDevice).toHaveBeenCalledWith(null);
    expect(router.replace).toHaveBeenCalledWith('/setup');
  });
});
