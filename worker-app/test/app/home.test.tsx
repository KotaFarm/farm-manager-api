import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { api } from '../../src/lib/api';
import { discard, listPending, syncOutbox } from '../../src/lib/outbox';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import HomeScreen from '../../src/app/home';
import { ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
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

// Only the clock is fake (today is 29 Nov 2026); timers stay real for userEvent.
const REAL_TIMERS = ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'] as const;
beforeAll(() => jest.useFakeTimers({ now: new Date('2026-11-29T10:00:00'), doNotFake: [...REAL_TIMERS] }));
afterAll(() => jest.useRealTimers());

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
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  expect(mockSync).not.toHaveBeenCalled();
});

test('greets the worker, adds up today, marks today\'s entries sent, lists earlier ones', async () => {
  await render(<HomeScreen />);
  expect(screen.getByText('Namaste, Ramesh')).toBeOnTheScreen();
  expect(await screen.findByText('Weeding · Okra Field · 2 × 3 h')).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('7.5 h');
  expect(screen.getByText(/Today · आज · 29 Nov/)).toBeOnTheScreen();
  expect(screen.queryByTestId('today-kg')).not.toBeOnTheScreen();
  expect(screen.getByText('Weeding, Irrigation')).toBeOnTheScreen();
  expect(screen.getByText('Irrigation · 1 × 1.5 h')).toBeOnTheScreen();
  expect(screen.getByText(/Sent ✓/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Work photo')).toBeOnTheScreen();
  // Yesterday's note-only entry is under Earlier, with its date.
  expect(screen.getByText(/^Earlier/)).toBeOnTheScreen();
  expect(screen.getByText('28 Nov · Note')).toBeOnTheScreen();
  expect(mockSync).toHaveBeenCalledWith('tok', 'w1'); // only this worker's entries go with this login
  expect(mockPending).toHaveBeenCalledWith('w1');
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
});

test('says how many entries were sent', async () => {
  mockSync.mockResolvedValue({ ...done, sent: 1 });
  await render(<HomeScreen />);
  expect(await screen.findByText(/1 entry sent/)).toBeOnTheScreen();
});

test('offline: waiting entries count towards today and say so; Send now retries', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 2, error: 'No internet connection' });
  mockPending.mockResolvedValue([
    pendingEntry('a', { label: 'Weeding · Okra Field', lastError: 'No internet connection', stuck: false }),
    { ...pendingEntry('old', { photos: [{ uri: 'file:///w.jpg', mimeType: 'image/jpeg' }] }), payload: { ...pendingEntry('old').payload, activityDate: '2026-11-27', lines: [{ activityTypeId: '2', workerCount: 1, hoursEach: 1 }, { activityTypeId: '1', workerCount: 1, hoursEach: 1 }] } },
  ]);
  mockApi.recentActivities.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Weeding · Okra Field')).toBeOnTheScreen();
  expect(screen.getByText('27 Nov · 2 lines')).toBeOnTheScreen();
  expect(screen.getAllByText(/Waiting for signal/)).toHaveLength(2);
  expect(screen.getByLabelText('Work photo')).toBeOnTheScreen();
  // Only today's waiting entry counts: 2 people × 3 h.
  expect(screen.getByTestId('today-hours')).toHaveTextContent('6 h');
  expect(screen.queryByText('Remove')).not.toBeOnTheScreen();
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();

  mockSync.mockResolvedValue({ ...done, sent: 2 });
  mockPending.mockResolvedValue([]);
  await userEvent.setup().press(screen.getByRole('button', { name: /Send now/ }));
  expect(await screen.findByText(/2 entries sent/)).toBeOnTheScreen();
});

test('nothing yet today', async () => {
  mockApi.recentActivities.mockResolvedValue([]);
  await render(<HomeScreen />);
  expect(await screen.findByText(/^Nothing yet today. Tap “Add work”./)).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('0 h');
  expect(screen.queryByText(/^Earlier/)).not.toBeOnTheScreen();
});

test('an entry the server already has shows once, as sent', async () => {
  mockPending.mockResolvedValue([pendingEntry('c', { label: 'Again' })]);
  await render(<HomeScreen />);
  expect(await screen.findByText('Weeding, Irrigation')).toBeOnTheScreen();
  expect(screen.queryByText('Again')).not.toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('7.5 h');
});

test('no signal: shows the recent work saved last time', async () => {
  await render(<HomeScreen />);
  expect(await screen.findByText('Okra weeds done')).toBeOnTheScreen();
  await screen.unmount();

  mockApi.recentActivities.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Okra weeds done')).toBeOnTheScreen();
});

test('a rejected entry can be removed, and does not count', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 2, error: 'Unknown zone' });
  mockApi.recentActivities.mockResolvedValue([]);
  mockPending
    .mockResolvedValueOnce([
      pendingEntry('bad', { lastError: 'Unknown zone', stuck: true }),
      { ...pendingEntry('two'), payload: { ...pendingEntry('two').payload, description: 'Rain all day', lines: [] } },
    ])
    .mockResolvedValueOnce([]);
  await render(<HomeScreen />);
  expect(await screen.findByText('Not accepted: Unknown zone')).toBeOnTheScreen();
  expect(screen.getByText('Note')).toBeOnTheScreen();
  expect(screen.getByText('Rain all day')).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('0 h');
  await userEvent.setup().press(screen.getByRole('button', { name: 'Remove' }));
  expect(mockDiscard).toHaveBeenCalledWith('bad');
});

test('an expired login goes back to the PIN screen', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 1, needsLogin: true });
  await render(<HomeScreen />);
  await screen.findByText('Namaste, Ramesh');
  await new Promise((r) => setTimeout(r, 0));
  expect(state.setSession).toHaveBeenCalledWith(null);
  expect(router.replace).toHaveBeenCalledWith('/');
});

test('harvests: today\'s kg (sent and waiting), grades, notes, photos, earlier ones', async () => {
  mockPending.mockResolvedValue([
    { kind: 'harvest', label: 'Okra · 2.5 kg', payload: { harvestDate: '2026-11-29', clientId: 'h1', cropId: '17', weightKg: 2.5, notes: 'Small ones' }, photos: [], queuedAt: 'x' },
    { kind: 'harvest', label: 'Guava · 1 kg', payload: { harvestDate: '2026-11-28', clientId: 'h2', cropId: '15', weightKg: 1 }, photos: [], queuedAt: 'x' },
  ]);
  mockApi.recentHarvests.mockResolvedValue([
    { id: '1', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: 'भिंडी' }, weightKg: 3, quality: 'HIGH', notes: 'Tender', clientId: null, enteredByLabel: 'Ramesh', photos: [{ url: 'https://s/h.jpg' }] },
    { id: '2', harvestDate: '2026-11-26T00:00:00.000Z', crop: { id: '15', name: 'Guava', localName: null }, weightKg: 1.25, quality: null, notes: null, clientId: null, enteredByLabel: 'Ramesh', photos: [] },
  ]);
  await render(<HomeScreen />);
  expect(await screen.findByText('Okra · भिंडी')).toBeOnTheScreen();
  expect(screen.getByText('3 kg')).toBeOnTheScreen();
  expect(screen.getByText('Grade: High')).toBeOnTheScreen();
  expect(screen.getByText('Tender')).toBeOnTheScreen();
  expect(screen.getByLabelText('Harvest photo')).toBeOnTheScreen();
  expect(screen.getByText('Okra · 2.5 kg')).toBeOnTheScreen();
  expect(screen.getByText('Small ones')).toBeOnTheScreen();
  expect(screen.getByText('28 Nov · Guava · 1 kg')).toBeOnTheScreen();
  expect(screen.getByText('26 Nov · Guava')).toBeOnTheScreen();
  expect(screen.getByTestId('today-kg')).toHaveTextContent(/5.5 kg harvested/);
  expect(mockApi.recentHarvests).toHaveBeenCalledWith('tok', 10);
});

test('Add work, Add harvest and Switch', async () => {
  const user = userEvent.setup();
  await render(<HomeScreen />);
  await user.press(screen.getByTestId('add-work'));
  expect(router.push).toHaveBeenCalledWith('/add-work');
  await user.press(screen.getByTestId('add-harvest'));
  expect(router.push).toHaveBeenCalledWith('/add-harvest');
  await user.press(screen.getByRole('button', { name: 'Switch' }));
  expect(state.setSession).toHaveBeenCalledWith(null);
  expect(router.replace).toHaveBeenCalledWith('/');
});

test('a worker limited to looking sees their entries but no add buttons; with nothing, nothing is fetched', async () => {
  state.session = { ...session, permissions: ['field:read'] };
  mockApi.recentActivities.mockResolvedValue([]);
  await render(<HomeScreen />);
  expect(await screen.findByText(/Namaste/)).toBeOnTheScreen();
  expect(screen.queryByTestId('add-work')).not.toBeOnTheScreen();
  expect(screen.queryByTestId('add-harvest')).not.toBeOnTheScreen();
  await waitFor(() => expect(mockApi.recentHarvests).toHaveBeenCalled());
  expect(mockApi.recentActivities).toHaveBeenCalled();
  expect(await screen.findByText(/^Nothing yet today\. ·/)).toBeOnTheScreen();

  mockApi.recentHarvests.mockClear();
  mockApi.recentActivities.mockClear();
  state.session = { ...session, permissions: [] };
  await render(<HomeScreen />);
  expect(await screen.findByText(/Namaste/)).toBeOnTheScreen();
  expect(mockApi.recentHarvests).not.toHaveBeenCalled();
  expect(mockApi.recentActivities).not.toHaveBeenCalled();
});

describe('Link Google', () => {
  beforeEach(() => {
    state.session = session;
    ownerState.enabled = true;
    ownerState.linkGoogle.mockReset();
  });

  test('links Google and remembers it on this phone', async () => {
    ownerState.linkGoogle.mockResolvedValue({ kind: 'linked' });
    await render(<HomeScreen />);
    await userEvent.setup().press(await screen.findByRole('link', { name: /Link Google/ }));
    expect(ownerState.linkGoogle).toHaveBeenCalledWith('tok');
    expect(state.setSession).toHaveBeenCalledWith({ ...session, google: true });
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('closing the window changes nothing; a failure is shown', async () => {
    ownerState.linkGoogle.mockResolvedValueOnce(false);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('link', { name: /Link Google/ }));
    expect(router.replace).not.toHaveBeenCalledWith('/home');
    ownerState.linkGoogle.mockRejectedValueOnce(new Error('This Google account is already linked to another worker'));
    await user.press(screen.getByRole('link', { name: /Link Google/ }));
    expect(await screen.findByText(/already linked/)).toBeOnTheScreen();
  });

  test('hidden once linked, or when the app has no Google sign-in', async () => {
    state.session = { ...session, google: true };
    const r = await render(<HomeScreen />);
    await screen.findByText('Namaste, Ramesh');
    expect(screen.queryByTestId('link-google')).not.toBeOnTheScreen();
    state.session = session;
    ownerState.enabled = false;
    await r.rerender(<HomeScreen />);
    expect(screen.queryByTestId('link-google')).not.toBeOnTheScreen();
  });
});

test('pull down to refresh syncs and reloads', async () => {
  await render(<HomeScreen />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  const scroll = screen.getByTestId('home-scroll');
  scroll.props.refreshControl.props.onRefresh();
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
});

test('the language chooser is at the bottom of the home screen', async () => {
  await render(<HomeScreen />);
  expect(await screen.findByRole('button', { name: 'English' })).toBeOnTheScreen();
});
