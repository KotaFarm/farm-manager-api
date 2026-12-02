import { setCurrentLang } from '../../src/lib/lang';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { currentLocation, newClientId, pickFromGallery, pickPhoto } from '../../src/lib/device';
import { enqueue } from '../../src/lib/outbox';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import AddWorkScreen from '../../src/app/add-work';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn() }));
jest.mock('../../src/lib/device', () => ({
  newClientId: jest.fn(() => 'client-1'),
  pickPhoto: jest.fn(), pickFromGallery: jest.fn(),
  currentLocation: jest.fn(),
}));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-11-29' }));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), yesterdayISO: () => '2026-11-28' }));

const LAST = 'farmwork.read.lastWork.f1.w1';

const mockCatalog = useCatalog as jest.Mock;
const mockEnqueue = enqueue as jest.Mock;
const mockPick = pickPhoto as jest.Mock;
const mockLocation = currentLocation as jest.Mock;

const catalog = {
  zones: [
    { id: '7', name: 'Okra Field', crop: null },
    { id: '8', name: 'Vegetable Beds', crop: null },
  ],
  activityTypes: [
    { id: '1', name: 'Irrigation', localName: 'सिंचाई', icon: 'irrigation' },
    { id: '2', name: 'Weeding', localName: 'निराई', icon: 'weeding' },
  ],
};
const refresh = jest.fn();

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Object.assign(state, { ready: true, session });
  mockCatalog.mockReturnValue({ catalog, error: null, refresh });
  mockLocation.mockResolvedValue({ latitude: 25.18, longitude: 75.83 });
  router.canGoBack.mockReturnValue(true);
});

test('needs a login', async () => {
  state.session = null;
  await render(<AddWorkScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
});

test('loading, and a load error with retry', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh });
  const r = await render(<AddWorkScreen />);
  expect(screen.queryByText('What work?')).not.toBeOnTheScreen();
  mockCatalog.mockReturnValue({ catalog: null, error: 'No internet connection', refresh });
  await r.rerender(<AddWorkScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalled();
});

test('three steps: what → where → how long, then more work, a photo and a note; saves on the phone', async () => {
  mockPick.mockResolvedValueOnce({ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  expect(screen.getByLabelText('Step 1 of 3')).toBeOnTheScreen();
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();

  // Tapping a choice moves on by itself.
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  expect(screen.getByLabelText('Step 2 of 3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  expect(screen.getByLabelText('Step 3 of 3')).toBeOnTheScreen();
  expect(screen.getByText('Weeding · Okra Field')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'More workers' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  expect(screen.getByText('= 6 labour-hours')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: '+ More work' }));
  expect(screen.getByLabelText('Step 1 of 3')).toBeOnTheScreen();
  expect(screen.getByText('6 h')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Weeding' })).not.toBeSelected();

  // Not in one field: Next skips Where.
  await user.press(screen.getByRole('button', { name: 'Irrigation' }));
  await user.press(screen.getByTestId('next'));
  await user.press(screen.getByRole('button', { name: 'Fewer workers' }));
  await user.press(screen.getByRole('button', { name: 'Fewer hours' }));
  await user.press(screen.getByRole('button', { name: /Take photo/ }));
  expect(await screen.findByLabelText('Work photo')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Take photo/ })); // cancelled
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  await user.press(screen.getByRole('button', { name: 'From gallery' }));
  await user.press(screen.getByRole('button', { name: 'From gallery' })); // cancelled
  await user.type(screen.getByLabelText('Note'), 'Drip line checked');
  await user.press(screen.getByRole('button', { name: /Save/ }));

  const lines = [
    { activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3 },
    { activityTypeId: '1', workerCount: 1, hoursEach: 2.5 },
  ];
  expect(mockEnqueue).toHaveBeenCalledWith({
    by: 'w1',
    payload: { activityDate: '2026-11-29', clientId: 'client-1', lines, description: 'Drip line checked', latitude: 25.18, longitude: 75.83 },
    photos: [{ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g.jpg', mimeType: 'image/jpeg' }],
    queuedAt: expect.any(String),
    label: 'Weeding · Okra Field, Irrigation',
  });
  expect(router.back).toHaveBeenCalled();
  expect(newClientId).toHaveBeenCalled();
  // Remembered for "Same as yesterday" tomorrow.
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem(LAST)) as string)).toEqual({ date: '2026-11-29', lines }));
});

test('asks to pick the work first', async () => {
  await render(<AddWorkScreen />);
  await userEvent.setup().press(screen.getByTestId('next'));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Step 1 of 3')).toBeOnTheScreen();
});

test('a note alone can be saved (but not nothing); without history, back goes home', async () => {
  router.canGoBack.mockReturnValue(false);
  mockLocation.mockResolvedValue(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByRole('link', { name: /Just a note/ }));
  expect(screen.queryByText('Who and how long?')).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Save/ }));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText('Note'), 'Rain all day, no work');
  await user.press(screen.getByRole('button', { name: /Save/ }));
  expect(mockEnqueue.mock.calls[0][0]).toEqual({
    by: 'w1',
    payload: { activityDate: '2026-11-29', clientId: 'client-1', lines: [], description: 'Rain all day, no work' },
    photos: [],
    queuedAt: expect.any(String),
  });
  expect(router.replace).toHaveBeenCalledWith('/home');
  expect(await AsyncStorage.getItem(LAST)).toBeNull();
});

test('Back steps back one step at a time, then leaves; tapping the field again clears it', async () => {
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Step 2 of 3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  expect(screen.getByRole('button', { name: 'Okra Field' })).not.toBeSelected();
  expect(screen.getByLabelText('Step 2 of 3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Step 1 of 3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});

test('"Same as yesterday" repeats the last entry in one tap, leaving out work the farm no longer has', async () => {
  await AsyncStorage.setItem(
    LAST,
    JSON.stringify({
      date: '2026-11-28',
      lines: [
        { activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 4 },
        { activityTypeId: '99', workerCount: 1, hoursEach: 1 },
        { activityTypeId: '1', zoneId: '99', workerCount: 1, hoursEach: 2 },
      ],
    }),
  );
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  expect(await screen.findByText('Same as yesterday · कल जैसा')).toBeOnTheScreen();
  expect(screen.getByText('Weeding · Okra Field, Irrigation')).toBeOnTheScreen();
  await user.press(screen.getByTestId('same-as-last'));
  expect(screen.getByLabelText('Step 3 of 3')).toBeOnTheScreen();
  expect(screen.getByText('12 h')).toBeOnTheScreen();
  expect(screen.queryByText('Who and how long?')).not.toBeOnTheScreen();

  // Fix it up: drop a line, look at step 1 (no repeat card now), then come back with Next.
  await user.press(screen.getByRole('button', { name: 'Remove line 2' }));
  await user.press(screen.getByRole('button', { name: '+ More work' }));
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();
  expect(screen.queryByRole('link', { name: /Just a note/ })).not.toBeOnTheScreen();
  await user.press(screen.getByTestId('next'));
  await user.press(screen.getByRole('button', { name: /Save/ }));
  expect(mockEnqueue.mock.calls[0][0].payload.lines).toEqual([{ activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 4 }]);
  expect(mockEnqueue.mock.calls[0][0].label).toBe('Weeding · Okra Field');
});

test('no repeat card when none of last time\'s work is left', async () => {
  await AsyncStorage.setItem(LAST, JSON.stringify({ date: '2026-11-20', lines: [{ activityTypeId: '99', workerCount: 1, hoursEach: 1 }] }));
  await render(<AddWorkScreen />);
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();
});

test('lines show "Work" for an activity type that has since disappeared', async () => {
  const user = userEvent.setup();
  const r = await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByTestId('next'));
  await user.press(screen.getByRole('button', { name: '+ More work' }));
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [] }, error: null, refresh });
  await r.rerender(<AddWorkScreen />);
  expect(screen.getByText(/^Work 1/)).toBeOnTheScreen();
});

test('in English only, the steps and title drop the Hindi', async () => {
  setCurrentLang('en');
  await render(<AddWorkScreen />);
  expect(screen.getByText('Add Work')).toBeOnTheScreen();
  expect(screen.getByText('29 Nov')).toBeOnTheScreen();
  expect(screen.queryByText(/सिंचाई/)).not.toBeOnTheScreen();
  setCurrentLang('hi');
  await render(<AddWorkScreen />);
  expect(screen.getByText('काम जोड़ें')).toBeOnTheScreen();
  expect(screen.getByText('1. क्या')).toBeOnTheScreen();
  setCurrentLang('both');
});
