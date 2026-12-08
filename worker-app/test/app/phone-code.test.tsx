import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { api } from '../../src/lib/api';
import { router } from '../mocks/expo-router';
import { device, session, state } from '../mocks/session';
import LoginScreen from '../../src/app/login';
import PhoneCodePage from '../../src/app/phone-code';
import { PhoneCodeEntry } from '../../src/components/PhoneCodeEntry';
import * as phoneCode from '../../src/lib/phoneCode';

const mockCodes = { on: true };
jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/config', () => ({
  ...jest.requireActual('../../src/lib/config'),
  phoneCodesEnabled: () => mockCodes.on,
}));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { deviceSetup: jest.fn(), login: jest.fn(), sendCode: jest.fn(), codeLogin: jest.fn() },
}));
jest.mock('../../src/lib/phoneCode', () => ({
  ...jest.requireActual('../../src/lib/phoneCode'),
  codeByBrowser: jest.fn(),
  sendPhoneCode: jest.fn(),
}));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `farmwork://${path}` }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(), maybeCompleteAuthSession: jest.fn() }));
const mockApi = api as unknown as Record<'sendCode' | 'codeLogin' | 'login', jest.Mock>;
const mockPhone = phoneCode as unknown as { codeByBrowser: jest.Mock; sendPhoneCode: jest.Mock };

const ask = {
  phone: '+919876543210',
  sentTo: '••••3210',
  expiresAt: '2026-12-10T10:10:00Z',
  resendAfterSeconds: 60,
};
// Another farm's phone, set up with its farm code: the last digits come with the names.
const withPhone = {
  ...device,
  farm: { ...device.farm, slug: 'other' },
  workers: [
    { id: 'w1', name: 'Ramesh', phoneEnd: '••••3210' },
    { id: 'w2', name: 'Sita', phoneEnd: null },
  ],
};
const codeLink = /Forgot PIN\? Get a code by SMS/;
const os = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  mockCodes.on = true;
  Object.assign(state, { ready: true, device: withPhone, session: null });
  mockApi.sendCode.mockResolvedValue(ask);
  mockApi.codeLogin.mockResolvedValue(session);
});
afterEach(() => {
  Platform.OS = os;
});

const tap = async (user: ReturnType<typeof userEvent.setup>, digits: string) => {
  for (const d of digits) await user.press(screen.getByRole('button', { name: d }));
};

describe('login screen: code by SMS', () => {
  test('offered only for a worker with a saved number, when codes are set up', async () => {
    const user = userEvent.setup();
    const r = await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Sita' }));
    expect(screen.queryByText(codeLink)).not.toBeOnTheScreen();
    await user.press(screen.getByRole('link', { name: /Not you/ }));
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    expect(screen.getByRole('link', { name: /••••3210/ })).toBeOnTheScreen();
    mockCodes.on = false;
    await r.rerender(<LoginScreen />);
    expect(screen.queryByText(codeLink)).not.toBeOnTheScreen();
  });

  test('without a farm code the worker types their own number first', async () => {
    state.device = {
      ...device,
      workers: [{ id: 'w1', name: 'Ramesh', phoneEnd: null, sms: true }],
    };
    mockPhone.codeByBrowser.mockResolvedValue('id-token');
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: codeLink }));
    expect(screen.getByRole('button', { name: /Send code/ })).toBeDisabled();
    await user.type(screen.getByLabelText('Your mobile number'), '98765 43210 ');
    await user.press(screen.getByRole('button', { name: /Send code/ }));
    expect(mockApi.sendCode).toHaveBeenCalledWith({ farm: 'kovana' }, 'w1', '98765 43210');
    expect(mockApi.codeLogin).toHaveBeenCalledWith({ farm: 'kovana' }, 'w1', 'id-token');
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('a wrong number is shown and the number box stays', async () => {
    state.device = {
      ...device,
      workers: [{ id: 'w1', name: 'Ramesh', phoneEnd: null, sms: true }],
    };
    mockApi.sendCode.mockRejectedValueOnce(new Error("That isn't the number saved for you. Check it, or ask the farm owner."));
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: codeLink }));
    await user.type(screen.getByLabelText('Your mobile number'), '9876500000');
    await user.press(screen.getByRole('button', { name: /Send code/ }));
    expect(screen.getByText(/isn't the number saved for you/)).toBeOnTheScreen();
    expect(screen.getByLabelText('Your mobile number')).toBeOnTheScreen();
    // Back to the names forgets the number
    await user.press(screen.getByRole('link', { name: /Not you/ }));
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    expect(screen.queryByLabelText('Your mobile number')).not.toBeOnTheScreen();
  });

  test('on a phone: the sign-in window gives a token, which logs in', async () => {
    mockPhone.codeByBrowser.mockResolvedValue('id-token');
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: /••••3210/ }));
    expect(mockApi.sendCode).toHaveBeenCalledWith({ joinCode: 'QWVW-P8YN' }, 'w1', undefined);
    expect(mockPhone.codeByBrowser).toHaveBeenCalledWith('+919876543210');
    expect(mockApi.codeLogin).toHaveBeenCalledWith({ joinCode: 'QWVW-P8YN' }, 'w1', 'id-token');
    expect(state.setSession).toHaveBeenCalledWith(session);
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('closing the window stays on the PIN; a refusal is shown', async () => {
    mockPhone.codeByBrowser.mockResolvedValue(null);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: /••••3210/ }));
    expect(mockApi.codeLogin).not.toHaveBeenCalled();
    expect(screen.getByText(/Your PIN/)).toBeOnTheScreen();
    mockApi.sendCode.mockRejectedValueOnce(new Error('Too many codes this hour. Try again later, or use your PIN.'));
    await user.press(screen.getByRole('link', { name: /••••3210/ }));
    expect(screen.getByText(/Too many codes this hour/)).toBeOnTheScreen();
  });

  test('on the web: the code is typed right here', async () => {
    Platform.OS = 'web';
    const confirm = jest.fn(async () => 'id-token');
    mockPhone.sendPhoneCode.mockResolvedValue(confirm);
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: /••••3210/ }));
    expect(await screen.findByText(/Sent to ••••3210/)).toBeOnTheScreen();
    expect(mockPhone.sendPhoneCode).toHaveBeenCalledWith('+919876543210');
    await tap(user, '123456');
    expect(confirm).toHaveBeenCalledWith('123456');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(mockApi.codeLogin).toHaveBeenCalledWith({ joinCode: 'QWVW-P8YN' }, 'w1', 'id-token');
  });

  test('on the web: "Use my PIN instead" goes back to the PIN pad', async () => {
    Platform.OS = 'web';
    mockPhone.sendPhoneCode.mockResolvedValue(jest.fn());
    const user = userEvent.setup();
    await render(<LoginScreen />);
    await user.press(screen.getByRole('button', { name: 'Ramesh' }));
    await user.press(screen.getByRole('link', { name: /••••3210/ }));
    await user.press(await screen.findByRole('link', { name: /Use my PIN instead/ }));
    expect(screen.getByText(/Your PIN/)).toBeOnTheScreen();
  });
});

describe('PhoneCodeEntry', () => {
  test('a wrong code says so and clears; the right one hands over the token', async () => {
    const confirm = jest
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'auth/invalid-verification-code' }))
      .mockResolvedValueOnce('id-token');
    let sent: (f: typeof confirm) => void = () => undefined;
    mockPhone.sendPhoneCode.mockReturnValue(new Promise((done) => (sent = done)));
    const onToken = jest.fn(async () => undefined);
    const user = userEvent.setup();
    await render(<PhoneCodeEntry phone="+919876543210" sentTo="••••3210" onToken={onToken} onCancel={jest.fn()} />);
    expect(screen.getByText(/Sending a code to ••••3210/)).toBeOnTheScreen();
    sent(confirm);
    await screen.findByText(/Sent to ••••3210/);
    await tap(user, '111111');
    expect(await screen.findByText(/Couldn't send the code/)).toBeOnTheScreen(); // native stub's wording
    expect(screen.getByLabelText('PIN, 0 digits entered')).toBeOnTheScreen();
    await tap(user, '123456');
    expect(onToken).toHaveBeenCalledWith('id-token');
  });

  test('a login refused by the API shows its message', async () => {
    mockPhone.sendPhoneCode.mockResolvedValue(jest.fn(async () => 'id-token'));
    const user = userEvent.setup();
    await render(
      <PhoneCodeEntry phone="+919876543210" sentTo="••••3210" onToken={jest.fn().mockRejectedValue(new Error('This code has expired. Ask for a new one.'))} onCancel={jest.fn()} />,
    );
    await screen.findByText(/Sent to/);
    await tap(user, '123456');
    expect(await screen.findByText('This code has expired. Ask for a new one.')).toBeOnTheScreen();
  });

  test('a failed send can be tried again', async () => {
    mockPhone.sendPhoneCode.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(jest.fn());
    const user = userEvent.setup();
    await render(<PhoneCodeEntry phone="+919876543210" sentTo="••••3210" onToken={jest.fn()} onCancel={jest.fn()} />);
    await user.press(await screen.findByRole('link', { name: /Try again/ }));
    expect(await screen.findByText(/Sent to/)).toBeOnTheScreen();
    expect(mockPhone.sendPhoneCode).toHaveBeenCalledTimes(2);
  });
});

describe('/phone-code page (opened by the phone app)', () => {
  const location = { hash: '', assign: jest.fn() };
  beforeEach(() => {
    (globalThis as unknown as { window: unknown }).window = Object.assign(globalThis.window ?? {}, { location });
    location.assign.mockReset();
  });

  test('sends the token back to the app only', async () => {
    Platform.OS = 'web';
    location.hash = `#${new URLSearchParams({ phone: '+919876543210', return: 'farmwork://phone-code' })}`;
    mockPhone.sendPhoneCode.mockResolvedValue(jest.fn(async () => 'id-token'));
    const user = userEvent.setup();
    await render(<PhoneCodePage />);
    await screen.findByText(/Sent to ••••3210/);
    await tap(user, '123456');
    await waitFor(() => expect(location.assign).toHaveBeenCalledWith('farmwork://phone-code#token=id-token'));
    await user.press(screen.getByRole('link', { name: /Use my PIN instead/ }));
    expect(location.assign).toHaveBeenLastCalledWith('farmwork://phone-code');
  });

  test('any other return address, no number, or not on the web: goes to the start', async () => {
    Platform.OS = 'web';
    location.hash = `#${new URLSearchParams({ phone: '+919876543210', return: 'https://evil.example/' })}`;
    const r = await render(<PhoneCodePage />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    location.hash = `#${new URLSearchParams({ return: 'farmwork://phone-code' })}`;
    await r.rerender(<PhoneCodePage key="2" />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    Platform.OS = 'ios';
    await r.rerender(<PhoneCodePage key="3" />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    expect(mockPhone.sendPhoneCode).not.toHaveBeenCalled();
  });
});

describe('codeByBrowser (phones)', () => {
  const real = jest.requireActual('../../src/lib/phoneCode') as typeof phoneCode;
  const open = WebBrowser.openAuthSessionAsync as jest.Mock;

  test('opens the web page with the number in the # part, and reads the token back', async () => {
    open.mockResolvedValueOnce({ type: 'success', url: 'farmwork://phone-code#token=abc' });
    expect(await real.codeByBrowser('+919876543210')).toBe('abc');
    const [page, back] = open.mock.calls[0];
    expect(page).toMatch(/\/phone-code#phone=%2B919876543210&return=/);
    expect(back).toMatch(/phone-code$/);
    open.mockResolvedValueOnce({ type: 'success', url: 'farmwork://phone-code' });
    expect(await real.codeByBrowser('+919876543210')).toBeNull();
    open.mockResolvedValueOnce({ type: 'cancel' });
    expect(await real.codeByBrowser('+919876543210')).toBeNull();
  });

  test('the web-only parts refuse on phones', async () => {
    await expect(real.sendPhoneCode('+919876543210')).rejects.toThrow(/sign-in window/);
    expect(real.codeErrorMessage(new Error('x'))).toMatch(/Couldn't send the code/);
  });
});
