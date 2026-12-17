import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, renderHook, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { NotificationSwitches, PushSetup, useOpenFromNotification } from '../../src/components/Notifications';
import { api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import type { MemberFarm } from '../../src/lib/types';
import { notifications } from '../mocks/expo-notifications';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { savePushDevice: jest.fn(), removePushDevice: jest.fn() },
}));
const savePushDevice = api.savePushDevice as jest.Mock;
const TOKEN = 'ExponentPushToken[phone1]';
const viewerFarm: MemberFarm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', role: 'viewer' };

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  savePushDevice.mockImplementation(async (_t: string, d: { token: string; harvests?: boolean; sales?: boolean; expenses?: boolean }) => ({
    token: d.token,
    harvests: d.harvests ?? true,
    sales: d.sales ?? true,
    expenses: d.expenses ?? true,
  }));
  notifications.permission = { granted: false, canAskAgain: true };
  notifications.requestPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  notifications.listeners = [];
  notifications.lastResponse = null;
  ownerState.farm = ownerFarm;
  ownerState.token.mockResolvedValue('gtok');
});

describe('PushSetup', () => {
  test('an Owner signed in: asks once and registers the phone', async () => {
    await render(<PushSetup />);
    await waitFor(() => expect(savePushDevice).toHaveBeenCalledWith('gtok', { token: TOKEN, platform: 'ios' }));
    expect(notifications.requestPermissionsAsync).toHaveBeenCalled();
  });

  test('nobody signed in, or a Viewer: nothing is asked', async () => {
    ownerState.farm = null;
    await render(<PushSetup />);
    ownerState.farm = viewerFarm;
    await render(<PushSetup />);
    await act(async () => undefined);
    expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  test('no signal: quiet, tried again next time', async () => {
    ownerState.token.mockRejectedValueOnce(new Error('offline'));
    await render(<PushSetup />);
    await act(async () => undefined);
    expect(savePushDevice).not.toHaveBeenCalled();
  });
});

test('a tapped notification opens its screen', async () => {
  const { unmount } = await renderHook(() => useOpenFromNotification());
  notifications.listeners[0]({ notification: { request: { content: { data: { url: '/sales?sale=7' } } } } });
  expect(router.push).toHaveBeenCalledWith('/sales?sale=7');
  await unmount();
  expect(notifications.remove).toHaveBeenCalled();
});

describe('NotificationSwitches', () => {
  const token = jest.fn(async () => 'gtok');

  test('not asked yet: one button turns them on, then a switch per kind', async () => {
    await render(<NotificationSwitches farm={ownerFarm} token={token} />);
    await userEvent.press(await screen.findByText('Turn on notifications'));
    expect(await screen.findByText('New harvests')).toBeOnTheScreen();
    expect(screen.getByText('New sales')).toBeOnTheScreen();
    expect(screen.getByTestId('notify-sales')).toHaveProp('value', true);
    expect(screen.getByText('Expenses')).toBeOnTheScreen();
  });

  test('a phone registered before expense news shows that switch on, as the server has it', async () => {
    notifications.permission = { granted: true, canAskAgain: true };
    await AsyncStorage.setItem(KEYS.push, JSON.stringify({ token: TOKEN, harvests: true, sales: true }));
    await render(<NotificationSwitches farm={ownerFarm} token={token} />);
    expect(await screen.findByTestId('notify-expenses')).toHaveProp('value', true);
    await act(async () => fireEvent(screen.getByTestId('notify-expenses'), 'valueChange', false));
    await waitFor(() => expect(screen.getByTestId('notify-expenses')).toHaveProp('value', false));
    expect(savePushDevice).toHaveBeenLastCalledWith('gtok', { token: TOKEN, platform: 'ios', expenses: false });
  });

  test('a switch turns one kind off for this phone', async () => {
    notifications.permission = { granted: true, canAskAgain: true };
    await AsyncStorage.setItem(KEYS.push, JSON.stringify({ token: TOKEN, harvests: true, sales: true }));
    await render(<NotificationSwitches farm={ownerFarm} token={token} />);
    await act(async () => fireEvent(await screen.findByTestId('notify-sales'), 'valueChange', false));
    await waitFor(() => expect(screen.getByTestId('notify-sales')).toHaveProp('value', false));
    expect(savePushDevice).toHaveBeenLastCalledWith('gtok', { token: TOKEN, platform: 'ios', sales: false });
    expect(screen.getByTestId('notify-harvests')).toHaveProp('value', true);
  });

  test('a failed change says why and keeps the switch', async () => {
    notifications.permission = { granted: true, canAskAgain: true };
    await AsyncStorage.setItem(KEYS.push, JSON.stringify({ token: TOKEN, harvests: true, sales: true }));
    savePushDevice.mockRejectedValueOnce(new Error('No internet connection'));
    await render(<NotificationSwitches farm={ownerFarm} token={token} />);
    await act(async () => fireEvent(await screen.findByTestId('notify-harvests'), 'valueChange', false));
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
    expect(screen.getByTestId('notify-harvests')).toHaveProp('value', true);
  });

  test('anything that is not an Error still shows a message', async () => {
    savePushDevice.mockRejectedValueOnce('nope');
    await render(<NotificationSwitches farm={ownerFarm} token={token} />);
    await userEvent.press(await screen.findByText('Turn on notifications'));
    expect(await screen.findByText('Something went wrong')).toBeOnTheScreen();
  });

  test('refused on the phone: points to phone settings', async () => {
    notifications.permission = { granted: false, canAskAgain: false };
    const spy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<NotificationSwitches farm={managerFarm} token={token} />);
    await userEvent.press(await screen.findByText('Open phone settings'));
    expect(spy).toHaveBeenCalled();
  });

  test('a Viewer gets none, so sees nothing', async () => {
    await render(<NotificationSwitches farm={viewerFarm} token={token} />);
    await act(async () => undefined);
    expect(screen.queryByTestId('notifications')).toBeNull();
  });
});
