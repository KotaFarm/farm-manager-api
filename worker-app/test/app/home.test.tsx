import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { api } from '../../src/lib/api';
import { discard, listPending, syncOutbox } from '../../src/lib/outbox';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import HomeScreen from '../../src/app/home';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { recentActivities: jest.fn(), recentHarvests: jest.fn() },
}));
jest.mock('../../src/lib/outbox', () => ({
  syncOutbox: jest.fn(),
  listPending: jest.fn(),
  discard: jest.fn(),
}));
const mockApi = api as unknown as { recentActivities: jest.Mock; recentHarvests: jest.Mock };
const mockSync = syncOutbox as jest.Mock;
const mockPending = listPending as jest.Mock;
const mockDiscard = discard as jest.Mock;

const done = { sent: 0, remaining: 0, needsLogin: false };
const pendingEntry = (clientId: string, extra = {}) => ({
  payload: { activityDate: '2026-11-29', clientId, lines: [{ activityTypeId: '2', workerCount: 2, hoursEach: 3 }] },
  photos: [],
  queuedAt: 'x',
  ...extra,
});
const recent = [
  {
    id: '3', activityDate: '2026-11-29T00:00:00.000Z', description: 'Okra weeds done', clientId: 'c', enteredByLabel: 'Ramesh',
    photos: [{ url: 'https://s/p.jpg' }], labourHours: 7.5,
    lines: [
      { id: '10', activityType: { id: '2', name: 'Weeding', localName: null }, zone: { id: '7', name: 'Okra Field' }, workerCount: 2, hoursEach: 3, labourHours: 6 },
      { id: '11', activityType: { id: '1', name: 'Irrigation', localName: null }, zone: null, workerCount: 1, hoursEach: 1.5, labourHours: 1.5 },
    ],
  },
  { id: '4', activityDate: '2026-11-28T00:00:00.000Z', description: null, clientId: null, enteredByLabel: 'Ramesh', photos: [], labourHours: 0, lines: [] },
];

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Object.assign(state, { ready: true, session });
  mockSync.mockResolvedValue(done);
  mockPending.mockResolvedValue([]);
  mockApi.recentActivities.mockResolvedValue(recent);
  mockApi.recentHarvests.mockResolvedValue([]);
});

test('needs a login', async () => {
  state.session = null;
  await render(<HomeScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
  expect(mockSync).not.toHaveBeenCalled();
});

test('greets the worker, sends waiting work, lists recent work', async () => {
  await render(<HomeScreen />);
  expect(screen.getByText('Namaste, Ramesh')).toBeOnTheScreen();
  expect(await screen.findByText('Weeding · Okra Field · 2 × 3 h')).toBeOnTheScreen();
  expect(screen.getByText('Irrigation · 1 × 1.5 h')).toBeOnTheScreen();
  expect(screen.getByText('7.5 h')).toBeOnTheScreen();
  expect(screen.getByLabelText('Work photo')).toBeOnTheScreen();
  expect(mockSync).toHaveBeenCalledWith('tok');
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
});

test('says how many entries were sent', async () => {
  mockSync.mockResolvedValue({ ...done, sent: 2 });
  await render(<HomeScreen />);
  expect(await screen.findByText(/2 entries sent/)).toBeOnTheScreen();
});

test('offline: shows what is waiting, and Send now retries', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 1, error: 'No internet connection' });
  mockPending.mockResolvedValue([pendingEntry('a', { lastError: 'No internet connection', stuck: false })]);
  mockApi.recentActivities.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  expect(await screen.findByText(/1 entry saved on this phone, waiting to send \(No internet connection\)/)).toBeOnTheScreen();
  expect(screen.getByText('2026-11-29 · 1 line · 6 h')).toBeOnTheScreen();
  expect(screen.queryByText('Remove')).not.toBeOnTheScreen();
  expect(screen.getByText(/Nothing yet/)).toBeOnTheScreen();

  mockSync.mockResolvedValue({ ...done, sent: 1 });
  mockPending.mockResolvedValue([]);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Send now' }));
  expect(await screen.findByText(/1 entry sent/)).toBeOnTheScreen();
});

test('no signal: shows the recent work saved last time', async () => {
  await render(<HomeScreen />);
  expect(await screen.findByText('Okra weeds done')).toBeOnTheScreen();
  await screen.unmount();

  mockApi.recentActivities.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Okra weeds done')).toBeOnTheScreen();
});

test('a rejected entry can be removed', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 2, error: 'Unknown zone' });
  mockPending
    .mockResolvedValueOnce([
      pendingEntry('bad', { lastError: 'Unknown zone', stuck: true }),
      { ...pendingEntry('two'), payload: { ...pendingEntry('two').payload, description: 'note', lines: [] } },
    ])
    .mockResolvedValueOnce([]);
  await render(<HomeScreen />);
  expect(await screen.findByText('Not accepted: Unknown zone')).toBeOnTheScreen();
  expect(screen.getByText('2026-11-29 · 0 lines · 0 h')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Remove' }));
  expect(mockDiscard).toHaveBeenCalledWith('bad');
});

test('an expired login goes back to the PIN screen', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 1, needsLogin: true });
  await render(<HomeScreen />);
  await screen.findByText('Namaste, Ramesh');
  await new Promise((r) => setTimeout(r, 0));
  expect(state.setSession).toHaveBeenCalledWith(null);
  expect(router.replace).toHaveBeenCalledWith('/login');
});

test('lists my harvests and harvests waiting to send', async () => {
  mockPending.mockResolvedValue([
    { kind: 'harvest', label: 'Okra · 2.5 kg', payload: { harvestDate: '2026-11-30', clientId: 'h1', cropId: '17', weightKg: 2.5 }, photos: [], queuedAt: 'x' },
  ]);
  mockApi.recentHarvests.mockResolvedValue([
    { id: '1', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: 'भिंडी' }, weightKg: 3, quality: 'HIGH', notes: 'Tender', clientId: null, enteredByLabel: 'Ramesh', photos: [] },
    { id: '2', harvestDate: '2026-11-28T00:00:00.000Z', crop: { id: '15', name: 'Guava', localName: null }, weightKg: 1.25, quality: null, notes: null, clientId: null, enteredByLabel: 'Ramesh', photos: [] },
  ]);
  await render(<HomeScreen />);
  expect(await screen.findByText('2026-11-29 · Okra · भिंडी')).toBeOnTheScreen();
  expect(screen.getByText('3 kg')).toBeOnTheScreen();
  expect(screen.getByText('Grade: High')).toBeOnTheScreen();
  expect(screen.getByText('Tender')).toBeOnTheScreen();
  expect(screen.getByText('2026-11-28 · Guava')).toBeOnTheScreen();
  expect(screen.getByText('2026-11-30 · Harvest · Okra · 2.5 kg')).toBeOnTheScreen();
  expect(mockApi.recentHarvests).toHaveBeenCalledWith('tok', 10);
});

test('Add work, Add harvest and Switch', async () => {
  const user = userEvent.setup();
  await render(<HomeScreen />);
  await user.press(screen.getByRole('button', { name: /Add work/ }));
  expect(router.push).toHaveBeenCalledWith('/add-work');
  await user.press(screen.getByRole('button', { name: /Add harvest/ }));
  expect(router.push).toHaveBeenCalledWith('/add-harvest');
  await user.press(screen.getByRole('button', { name: 'Switch' }));
  expect(state.setSession).toHaveBeenCalledWith(null);
  expect(router.replace).toHaveBeenCalledWith('/login');
});

test('a worker limited to looking sees their entries but no add buttons; with nothing, nothing is fetched', async () => {
  state.session = { ...session, permissions: ['field:read'] };
  await render(<HomeScreen />);
  expect(await screen.findByText(/Namaste/)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /Add work/ })).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /Add harvest/ })).not.toBeOnTheScreen();
  await waitFor(() => expect(mockApi.recentHarvests).toHaveBeenCalled());
  expect(mockApi.recentActivities).toHaveBeenCalled();

  mockApi.recentHarvests.mockClear();
  mockApi.recentActivities.mockClear();
  state.session = { ...session, permissions: [] };
  await render(<HomeScreen />);
  expect(await screen.findByText(/Namaste/)).toBeOnTheScreen();
  expect(mockApi.recentHarvests).not.toHaveBeenCalled();
  expect(mockApi.recentActivities).not.toHaveBeenCalled();
});
