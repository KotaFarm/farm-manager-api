import { Linking, Share } from 'react-native';
import { APP_URL, copyText, joinMessage, shareOnWhatsApp } from '../../src/lib/share';

const g = globalThis as { navigator?: unknown };
const realNavigator = g.navigator;
afterEach(() => {
  g.navigator = realNavigator;
  jest.restoreAllMocks();
});

test('the join message says where to go, and the code for any farm but the default one', () => {
  expect(APP_URL).toMatch(/^https:\/\//);
  expect(joinMessage('Kovana Natural Farm', 'QWVW-P8YN', 'kovana')).toBe(
    `Kovana Natural Farm: open ${APP_URL} on your phone, tap "Sign in with PIN", then pick your name and type your PIN.`,
  );
  expect(joinMessage('Other Farm', 'QWVW-P8YN', 'other')).toBe(
    `Other Farm: open ${APP_URL} on your phone, tap "Sign in with PIN", then press and hold "Tap your name", type the farm code QWVW-P8YN, then pick your name and type your PIN.`,
  );
});

test('WhatsApp opens with the text ready', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await shareOnWhatsApp('code A & B');
  expect(open).toHaveBeenCalledWith('https://wa.me/?text=code%20A%20%26%20B');
});

test('copy uses the clipboard where allowed, else the share sheet', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  const writeText = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  g.navigator = { clipboard: { writeText } };
  expect(await copyText('ABC')).toBe(true);
  expect(writeText).toHaveBeenCalledWith('ABC');
  expect(share).not.toHaveBeenCalled();
  expect(await copyText('ABC')).toBe(false);
  expect(share).toHaveBeenCalledWith({ message: 'ABC' });
  g.navigator = undefined;
  expect(await copyText('XYZ')).toBe(false);
  expect(share).toHaveBeenLastCalledWith({ message: 'XYZ' });
});
