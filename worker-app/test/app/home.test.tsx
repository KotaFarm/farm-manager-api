import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { api } from '../../src/lib/api';
import { discard, enqueue, listPending, syncOutbox } from '../../src/lib/outbox';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import { setCurrentLang } from '../../src/lib/lang';
import HomeScreen, { EARLIER_ROWS } from '../../src/app/home';
import { ownerState } from '../mocks/owner';
import { markJustSaved } from '../../src/lib/justSaved';
import { PREVIEW_ONLY, setPreviewing } from '../../src/lib/preview';
import { forgetWorkerPush, registerWorkerPush } from '../../src/lib/push';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { recentActivities: jest.fn(), recentHarvests: jest.fn(), farmHarvests: jest.fn() },
}));
jest.mock('../../src/lib/device', () => ({ newClientId: () => 'fix-1' }));
jest.mock('../../src/lib/push', () => ({ registerWorkerPush: jest.fn(), forgetWorkerPush: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({
  syncOutbox: jest.fn(),
  listPending: jest.fn(),
  discard: jest.fn(),
  enqueue: jest.fn(),
  isChange: jest.requireActual('../../src/lib/outbox').isChange,
}));
const mockRegisterPush = registerWorkerPush as jest.Mock;
const mockForgetPush = forgetWorkerPush as jest.Mock;
beforeEach(() => {
  mockRegisterPush.mockReset().mockResolvedValue(true);
  mockForgetPush.mockReset().mockResolvedValue(undefined);
});
const mockApi = api as unknown as { recentActivities: jest.Mock; recentHarvests: jest.Mock; farmHarvests: jest.Mock };
const mockSync = syncOutbox as jest.Mock;
const mockPending = listPending as jest.Mock;
const mockDiscard = discard as jest.Mock;
const mockEnqueue = enqueue as jest.Mock;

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
  mockApi.farmHarvests.mockResolvedValue([]);
});

test('needs a login', async () => {
  state.session = null;
  await render(<HomeScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  expect(mockSync).not.toHaveBeenCalled();
});

test('greets the worker, adds up today, marks today\'s entries sent, lists earlier ones', async () => {
  await render(<HomeScreen />);
  expect(screen.getByText('नमस्ते, Ramesh')).toBeOnTheScreen();
  expect(await screen.findByText('Weeding · Okra Field · 2 × 3 h')).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('7.5 h');
  expect(screen.getByText(/आज · Today · 29 Nov/)).toBeOnTheScreen();
  expect(screen.queryByTestId('today-kg')).not.toBeOnTheScreen();
  expect(screen.getByText('Weeding, Irrigation')).toBeOnTheScreen();
  expect(screen.getByText('Irrigation · 1 × 1.5 h')).toBeOnTheScreen();
  expect(screen.getByText(/Sent ✓/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Work photo')).toBeOnTheScreen();
  // Yesterday's note-only entry is under Earlier, with its date.
  expect(screen.getByText(/Earlier$/)).toBeOnTheScreen();
  expect(screen.getByText('28 Nov · Note')).toBeOnTheScreen();
  expect(mockSync).toHaveBeenCalledWith('tok', 'w1'); // only this worker's entries go with this login
  expect(mockPending).toHaveBeenCalledWith('w1');
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
});

test('Earlier is one line per entry, the first EARLIER_ROWS until "Show more"; a waiting fix shows its cloud', async () => {
  const days = Array.from({ length: EARLIER_ROWS + 2 }, (_, i) => ({
    ...recent[1], id: `e${i}`, activityDate: `2026-11-${String(27 - i).padStart(2, '0')}T00:00:00.000Z`,
  }));
  mockApi.recentActivities.mockResolvedValue(days);
  const old = { id: '9', harvestDate: '2026-11-28T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: 'भिंडी' }, weightKg: 3, quality: 'LOW', notes: null, clientId: 'h9', enteredByLabel: 'Ramesh', photos: [], createdAt: new Date('2026-11-28T18:00:00').toISOString() };
  mockApi.recentHarvests.mockResolvedValue([old]);
  mockPending.mockResolvedValue([{ kind: 'fix-harvest', id: '9', payload: { clientId: 'f', weightKg: 2 }, photos: [], queuedAt: 'x' }]);
  const user = userEvent.setup();
  await render(<HomeScreen />);
  expect(await screen.findByText('28 Nov · भिंडी')).toBeOnTheScreen();
  expect(screen.getByText('Okra · Low')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^28 Nov, भिंडी, 2 kg\./ })).toBeOnTheScreen();
  expect(screen.getAllByTestId(/^earlier-(work|harvest)/)).toHaveLength(EARLIER_ROWS);
  await user.press(screen.getByRole('link', { name: /Show more \(3\)/ }));
  expect(screen.getAllByTestId(/^earlier-(work|harvest)/)).toHaveLength(EARLIER_ROWS + 3);
  expect(screen.queryByRole('link', { name: /Show more/ })).not.toBeOnTheScreen();
  // A fix waiting: opened, it can't be fixed again, only closed.
  await user.press(screen.getByTestId('earlier-harvest:9'));
  expect(screen.queryByRole('link', { name: /Fix/ })).not.toBeOnTheScreen();
  expect(screen.getByRole('link', { name: /Close$/ })).toBeOnTheScreen();
});

test('greets in English on a phone set to English', async () => {
  setCurrentLang('en');
  await render(<HomeScreen />);
  expect(await screen.findByText('Namaste, Ramesh')).toBeOnTheScreen();
  setCurrentLang('both');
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
  expect(screen.queryByText(/Remove/)).not.toBeOnTheScreen();
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();

  mockSync.mockResolvedValue({ ...done, sent: 2 });
  mockPending.mockResolvedValue([]);
  await userEvent.setup().press(screen.getByRole('button', { name: /Send now/ }));
  expect(await screen.findByText(/2 entries sent/)).toBeOnTheScreen();
});

test('a waiting photo entry shows each photo\'s state; Try again sends', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 1, error: 'No internet connection' });
  mockPending.mockResolvedValue([
    pendingEntry('p', { label: 'Pump check', lastError: 'No internet connection', photos: [{ uri: 'file:///1.jpg', mimeType: 'image/jpeg', uploadedUrl: 'https://s/1.jpg' }, { uri: 'file:///2.jpg', mimeType: 'image/jpeg' }] }),
  ]);
  mockApi.recentActivities.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Pump check')).toBeOnTheScreen();
  expect(screen.getByTestId('upload-done')).toBeOnTheScreen();
  expect(screen.getByTestId('upload-waiting')).toBeOnTheScreen();
  expect(screen.getByText(/Waiting for signal/)).toBeOnTheScreen();
  const calls = mockSync.mock.calls.length;
  await userEvent.setup().press(screen.getByTestId('upload-retry'));
  expect(mockSync.mock.calls.length).toBeGreaterThan(calls);
});

test('nothing yet today', async () => {
  mockApi.recentActivities.mockResolvedValue([]);
  await render(<HomeScreen />);
  expect(await screen.findByText(/Nothing yet today. Tap “Add work”./)).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('0 h');
  expect(screen.queryByText(/Earlier$/)).not.toBeOnTheScreen();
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
  expect(await screen.findByText(/Not accepted.*: Unknown zone$/)).toBeOnTheScreen();
  expect(screen.getByText('Note')).toBeOnTheScreen();
  expect(screen.getByText('Rain all day')).toBeOnTheScreen();
  expect(screen.getByTestId('today-hours')).toHaveTextContent('0 h');
  await userEvent.setup().press(screen.getByRole('button', { name: /Remove/ }));
  expect(mockDiscard).toHaveBeenCalledWith('bad');
});

test('an expired login goes back to the PIN screen', async () => {
  mockSync.mockResolvedValue({ ...done, remaining: 1, needsLogin: true });
  await render(<HomeScreen />);
  await screen.findByText('नमस्ते, Ramesh');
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
  expect(await screen.findByText('भिंडी · Okra')).toBeOnTheScreen();
  expect(screen.getByText('3 kg')).toBeOnTheScreen();
  expect(screen.getByText('Grade: High')).toBeOnTheScreen();
  expect(screen.getByText('Tender')).toBeOnTheScreen();
  expect(screen.getByLabelText('Harvest photo')).toBeOnTheScreen();
  expect(screen.getByText('Okra · 2.5 kg')).toBeOnTheScreen();
  expect(screen.getByText('Small ones')).toBeOnTheScreen();
  expect(screen.getByText('28 Nov · Guava · 1 kg')).toBeOnTheScreen();
  expect(screen.getByText('26 Nov · Guava')).toBeOnTheScreen();
  expect(screen.getByTestId('today-kg')).toHaveTextContent(/5.5 kg तुड़ाई · harvested/);
  expect(mockApi.recentHarvests).toHaveBeenCalledWith('tok', 10);
});

test('Add work, Add harvest and Photo update; no Switch (it would show other workers)', async () => {
  const user = userEvent.setup();
  await render(<HomeScreen />);
  await user.press(screen.getByTestId('add-work'));
  expect(router.push).toHaveBeenCalledWith('/add-work');
  await user.press(screen.getByTestId('add-harvest'));
  await user.press(screen.getByTestId('photo-update'));
  expect(router.push).toHaveBeenCalledWith('/photo-update');
  expect(router.push).toHaveBeenCalledWith('/add-harvest');
  expect(screen.queryByRole('button', { name: 'Switch' })).not.toBeOnTheScreen();
});

test('a worker limited to looking sees their entries but no add buttons; with nothing, nothing is fetched', async () => {
  state.session = { ...session, permissions: ['field:read'] };
  mockApi.recentActivities.mockResolvedValue([]);
  await render(<HomeScreen />);
  expect(await screen.findByText(/नमस्ते/)).toBeOnTheScreen();
  expect(screen.queryByTestId('add-work')).not.toBeOnTheScreen();
  expect(screen.queryByTestId('add-harvest')).not.toBeOnTheScreen();
  await waitFor(() => expect(mockApi.recentHarvests).toHaveBeenCalled());
  expect(mockApi.recentActivities).toHaveBeenCalled();
  expect(await screen.findByText(/· Nothing yet today\.$/)).toBeOnTheScreen();

  mockApi.recentHarvests.mockClear();
  mockApi.recentActivities.mockClear();
  state.session = { ...session, permissions: [] };
  await render(<HomeScreen />);
  expect(await screen.findByText(/नमस्ते/)).toBeOnTheScreen();
  expect(mockApi.recentHarvests).not.toHaveBeenCalled();
  expect(mockApi.recentActivities).not.toHaveBeenCalled();
});

test('shows other people\'s harvests today, read only (not mine, not earlier days)', async () => {
  const user = userEvent.setup();
  const farmHarvest = (id: string, extra = {}) => ({
    id, harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: 'भिंडी' }, weightKg: 4, quality: null,
    enteredByLabel: 'Prabha', photos: [], createdAt: 'x', mine: false, ...extra,
  });
  mockApi.farmHarvests.mockResolvedValue([
    farmHarvest('1'),
    farmHarvest('2', { crop: { id: '15', name: 'Guava', localName: null }, weightKg: 9, enteredByLabel: 'Ramesh', mine: true }),
    farmHarvest('3', { harvestDate: '2026-11-28T00:00:00.000Z', enteredByLabel: 'Sonu' }),
    farmHarvest('4', { crop: { id: '15', name: 'Guava', localName: null }, weightKg: 1, enteredByLabel: 'Manager' }),
  ]);
  await render(<HomeScreen />);
  const others = await screen.findByTestId('others-harvests');
  expect(mockApi.farmHarvests).toHaveBeenCalledWith('tok');
  expect(screen.getByLabelText('Okra, 4 kg, Prabha')).toBeOnTheScreen();
  expect(screen.getByLabelText('Guava, 1 kg, Manager')).toHaveTextContent(/Guava1 kg/);
  expect(screen.queryByText(/Sonu/)).not.toBeOnTheScreen();
  expect(screen.queryByText('9 kg')).not.toBeOnTheScreen();
  // Nothing to fix: no button on another person's harvest.
  await user.press(screen.getByLabelText('Okra, 4 kg, Prabha'));
  expect(screen.queryByText(/Fix/)).not.toBeOnTheScreen();
  expect(others).toHaveTextContent(/By Prabha/);
  // Saved for Add harvest's duplicate check.
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('farmwork.read.farmHarvests.f1.w1')) as string)).toHaveLength(4));
});

test('an API without the farm list keeps the rest of home working', async () => {
  mockApi.farmHarvests.mockRejectedValue(new Error('404'));
  await render(<HomeScreen />);
  expect(await screen.findByText('Weeding · Okra Field · 2 × 3 h')).toBeOnTheScreen();
  expect(screen.queryByTestId('others-harvests')).not.toBeOnTheScreen();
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
    await screen.findByText('नमस्ते, Ramesh');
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

describe('fixing my own entries', () => {
  const justNow = '2026-11-29T09:30:00';
  const okra = { id: '1', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: null }, weightKg: 3, quality: 'HIGH', notes: 'Tender', clientId: 'h1', enteredByLabel: 'Ramesh', photos: [], createdAt: new Date(justNow).toISOString() };
  const weeding = { ...recent[0], id: '3', clientId: 'c3', createdAt: new Date(justNow).toISOString() };

  test('a sent harvest: change kg and grade, queued for sending', async () => {
    mockApi.recentActivities.mockResolvedValue([]);
    mockApi.recentHarvests.mockResolvedValue([okra]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('button', { name: /^Okra\. .*Tap to fix/ }));
    expect(screen.getByTestId('edit-sheet')).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Weight in kg'));
    await user.press(screen.getByTestId('fix-save'));
    expect(screen.getByText(/Enter the weight/)).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Weight in kg'), '2.5');
    await user.press(screen.getByRole('button', { name: 'Grade High' })); // tap again: no grade
    await user.press(screen.getByRole('button', { name: 'Grade Low' }));
    await user.clear(screen.getByLabelText('Note'));
    await user.press(screen.getByTestId('fix-save'));
    expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'fix-harvest', id: '1', by: 'w1', photos: [], payload: { clientId: 'fix-1', weightKg: 2.5, quality: 'LOW', notes: null },
    }));
    await waitFor(() => expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen());
  });

  test('a sent harvest: delete asks first; Keep it backs out', async () => {
    mockApi.recentActivities.mockResolvedValue([]);
    mockApi.recentHarvests.mockResolvedValue([{ ...okra, quality: null, notes: null }]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('button', { name: /^Okra\. .*Tap to fix/ }));
    await user.press(screen.getByTestId('fix-delete'));
    await user.press(screen.getByRole('button', { name: /Keep it/ }));
    await user.press(screen.getByTestId('fix-delete'));
    await user.press(screen.getByTestId('fix-delete-yes'));
    expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete-harvest', id: '1', payload: { clientId: 'fix-1' } }));
    expect(router.push).not.toHaveBeenCalled();
  });

  test('a sent work entry: delete and add again', async () => {
    mockApi.recentActivities.mockResolvedValue([weeding]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('button', { name: /^Weeding, Irrigation\. .*Tap to fix/ }));
    expect(screen.getByText('7.5 h · Weeding · Okra Field · 2 × 3 h · Irrigation · 1 × 1.5 h')).toBeOnTheScreen();
    await user.press(screen.getByTestId('fix-readd'));
    expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete-work', id: '3' }));
    expect(router.push).toHaveBeenCalledWith('/add-work');
  });

  test('an entry still on the phone is just dropped; close the sheet with ✕', async () => {
    mockPending.mockResolvedValue([pendingEntry('a', { label: 'Weeding · Okra Field' })]);
    mockApi.recentActivities.mockResolvedValue([]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('button', { name: /^Weeding · Okra Field\. .*Tap to fix/ }));
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    await waitFor(() => expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen());
    await user.press(screen.getByRole('button', { name: /^Weeding · Okra Field\. .*Tap to fix/ }));
    await user.press(screen.getByTestId('fix-delete'));
    await user.press(screen.getByTestId('fix-delete-yes'));
    expect(mockDiscard).toHaveBeenCalledWith('a');
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  test('yesterday evening\'s entry under Earlier can still be fixed; a waiting harvest can only be deleted', async () => {
    mockApi.recentActivities.mockResolvedValue([]);
    mockApi.recentHarvests.mockResolvedValue([{ ...okra, harvestDate: '2026-11-28T00:00:00.000Z', createdAt: new Date('2026-11-28T18:00:00').toISOString() }]);
    mockPending.mockResolvedValue([{ kind: 'harvest', label: 'Guava · 2 kg', payload: { harvestDate: '2026-11-29', clientId: 'g', cropId: '15', weightKg: 2 }, photos: [], queuedAt: 'x' }]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    // Earlier entries are one line each: tap to open, then Fix.
    expect(screen.queryByText('Tender')).not.toBeOnTheScreen();
    await user.press(await screen.findByTestId('earlier-harvest:1'));
    expect(screen.getByTestId('opened-harvest:1')).toBeOnTheScreen();
    await user.press(screen.getByRole('link', { name: /Fix/ }));
    expect(screen.getByTestId('fix-save')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    await user.press(screen.getByRole('link', { name: /Close$/ }));
    expect(screen.getByTestId('earlier-harvest:1')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: /^Guava · 2 kg\. .*Tap to fix/ }));
    expect(screen.queryByTestId('fix-save')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('fix-readd')).not.toBeOnTheScreen();
    expect(screen.getByTestId('fix-delete')).toBeOnTheScreen();
  });

  test('old entries and ones with a fix waiting are not tappable', async () => {
    mockApi.recentHarvests.mockResolvedValue([okra]);
    mockPending.mockResolvedValue([{ kind: 'fix-harvest', id: '1', payload: { clientId: 'f', weightKg: 1 }, photos: [], queuedAt: 'x' }]);
    await render(<HomeScreen />);
    expect(await screen.findByText('1 kg')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Tap to fix/ })).not.toBeOnTheScreen();
  });
});

describe('Saved · Undo after adding', () => {
  const sentHarvest = { id: '9', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: null }, weightKg: 3, quality: null, notes: null, clientId: 'hc', enteredByLabel: 'Ramesh', photos: [] };

  test('an entry still on the phone is dropped', async () => {
    markJustSaved({ clientId: 'p1', label: 'Weeding' });
    mockPending.mockResolvedValue([pendingEntry('p1')]);
    await render(<HomeScreen />);
    expect(await screen.findByText('सेव हो गया · Saved: Weeding')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByLabelText('Undo'));
    await waitFor(() => expect(mockDiscard).toHaveBeenCalledWith('p1'));
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  test('a work entry already sent gets a delete; a harvest too', async () => {
    markJustSaved({ clientId: 'c', label: 'Weeding · Okra Field' });
    const r = await render(<HomeScreen />);
    await userEvent.setup().press(await screen.findByLabelText('Undo'));
    await waitFor(() => expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete-work', id: '3', by: 'w1' })));
    await r.unmount();

    mockEnqueue.mockClear();
    mockApi.recentHarvests.mockResolvedValue([sentHarvest]);
    markJustSaved({ clientId: 'hc', label: 'Okra · 3 kg' });
    await render(<HomeScreen />);
    await userEvent.setup().press(await screen.findByLabelText('Undo'));
    await waitFor(() => expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete-harvest', id: '9' })));
  });

  test('no signal: looks in the saved lists; nothing found, nothing queued', async () => {
    mockApi.recentActivities.mockResolvedValueOnce(recent);
    const r = await render(<HomeScreen />);
    await screen.findByText('Weeding · Okra Field · 2 × 3 h');
    await r.unmount();
    mockApi.recentActivities.mockRejectedValue(new Error('offline'));
    markJustSaved({ clientId: 'c', label: 'Weeding' });
    await render(<HomeScreen />);
    await userEvent.setup().press(await screen.findByLabelText('Undo'));
    await waitFor(() => expect(mockEnqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: 'delete-work', id: '3' })));
    mockEnqueue.mockClear();
    markJustSaved({ clientId: 'gone', label: 'Weeding' });
    await render(<HomeScreen />);
    await userEvent.setup().press(await screen.findByLabelText('Undo'));
    await waitFor(() => expect(mockSync.mock.calls.length).toBeGreaterThan(4));
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
  });
});

test('Sign out asks first, then forgets the login and the farm (no name list for the next person)', async () => {
  mockPending.mockResolvedValue([pendingEntry('p1')]);
  const user = userEvent.setup();
  await render(<HomeScreen />);
  await user.press(await screen.findByRole('link', { name: /Sign out/ }));
  expect(await screen.findByText(/1 entry not sent yet/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Cancel/ }));
  expect(screen.queryByTestId('sign-out-confirm')).not.toBeOnTheScreen();
  expect(state.setSession).not.toHaveBeenCalled();
  mockPending.mockResolvedValue([]);
  await user.press(screen.getByRole('button', { name: 'अभी भेजें · Send now' }));
  await user.press(screen.getByRole('link', { name: /Sign out/ }));
  expect(await screen.findByText(/Sign out of this phone\?/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('sign-out-yes'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
  expect(state.setSession).toHaveBeenCalledWith(null);
  expect(state.setDevice).toHaveBeenCalledWith(null);
  // The Monday message stops on this phone too.
  expect(mockForgetPush).toHaveBeenCalledWith(session.token);
});

test('the phone registers for the Monday "your week" message once signed in; no signal is quiet', async () => {
  mockRegisterPush.mockRejectedValue(new Error('offline'));
  await render(<HomeScreen />);
  await waitFor(() => expect(mockRegisterPush).toHaveBeenCalledWith(session.token));
  expect(mockRegisterPush).toHaveBeenCalledTimes(1);
});

describe('an Owner viewing as this worker ("View as")', () => {
  const okra = { id: '1', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: null }, weightKg: 3, quality: 'HIGH', notes: null, clientId: 'h1', enteredByLabel: 'Ramesh', photos: [], createdAt: new Date('2026-11-29T09:30:00').toISOString() };
  beforeEach(() => setPreviewing(true));
  afterEach(() => setPreviewing(false));

  test('the phone is never registered for the worker\'s Monday message', async () => {
    mockApi.recentActivities.mockResolvedValue([]);
    mockApi.recentHarvests.mockResolvedValue([]);
    mockSync.mockResolvedValue(done);
    mockPending.mockResolvedValue([]);
    await render(<HomeScreen />);
    expect(await screen.findByTestId('today-hours')).toBeOnTheScreen();
    expect(mockRegisterPush).not.toHaveBeenCalled();
  });

  test('fixing, deleting or removing says nothing is saved and changes nothing', async () => {
    mockApi.recentActivities.mockResolvedValue([]);
    mockApi.recentHarvests.mockResolvedValue([okra]);
    mockSync.mockResolvedValue({ ...done, remaining: 1, error: 'Unknown zone' });
    mockPending.mockResolvedValue([pendingEntry('bad', { lastError: 'Unknown zone', stuck: true })]);
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await user.press(await screen.findByRole('button', { name: /^Okra\. .*Tap to fix/ }));
    await user.press(screen.getByTestId('fix-save'));
    expect(await screen.findByText(PREVIEW_ONLY)).toBeOnTheScreen();
    await user.press(await screen.findByRole('button', { name: /^Okra\. .*Tap to fix/ }));
    await user.press(screen.getByTestId('fix-delete'));
    await user.press(screen.getByTestId('fix-delete-yes'));
    await user.press(screen.getByRole('button', { name: /Remove/ }));
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
    expect(screen.getByText(PREVIEW_ONLY)).toBeOnTheScreen();
  });
});
