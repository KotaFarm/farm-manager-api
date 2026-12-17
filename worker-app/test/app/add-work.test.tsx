import { setCurrentLang } from '../../src/lib/lang';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { currentLocation, newClientId, pickFromGallery, pickPhoto } from '../../src/lib/device';
import { enqueue } from '../../src/lib/outbox';
import { takeJustSaved } from '../../src/lib/justSaved';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import AddWorkScreen from '../../src/app/add-work';
import { PREVIEW_ONLY, setPreviewing } from '../../src/lib/preview';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn(), forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({
  newClientId: jest.fn(() => 'client-1'),
  pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })),
  currentLocation: jest.fn(),
  VOICE_MAX_SECONDS: 30,
  keepVoice: jest.fn(async () => ({ uri: 'file:///docs/v.m4a', mimeType: 'audio/mp4', original: 'file:///docs/v.m4a', originalType: 'audio/mp4' })),
});
});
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

test('a reload waits for the saved login instead of sending the worker away', async () => {
  state.ready = false;
  state.session = null;
  await render(<AddWorkScreen />);
  expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
});

test('loading, and a load error with retry', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh });
  const r = await render(<AddWorkScreen />);
  expect(screen.queryByText('What work?')).not.toBeOnTheScreen();
  mockCatalog.mockReturnValue({ catalog: null, error: 'No internet connection', refresh });
  await r.rerender(<AddWorkScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: /Try again/ }));
  expect(refresh).toHaveBeenCalled();
});

test('one screen: work, field, people and hours, more work, a photo and a note; saves on the phone', async () => {
  mockPick.mockResolvedValueOnce({ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();

  // Everything is on one screen: tapping a choice just marks it.
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  expect(screen.getByRole('button', { name: 'Weeding' })).toBeSelected();
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  await user.press(screen.getByRole('button', { name: 'More workers' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  expect(screen.getByText(/= 6 कुल घंटे · labour-hours/)).toBeOnTheScreen();
  await user.press(screen.getByRole('link', { name: /More work/ }));
  expect(screen.getByText('6 h')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Weeding' })).not.toBeSelected();

  // The field stays picked for the next line; tap it again to clear it.
  await user.press(screen.getByRole('button', { name: 'Irrigation' }));
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  await user.press(screen.getByRole('button', { name: 'Fewer workers' }));
  await user.press(screen.getByRole('button', { name: 'Fewer hours' }));
  // One photo button: a sheet offers the camera first, then the gallery.
  await user.press(screen.getByTestId('add-photo'));
  expect(screen.getByLabelText('Photo tips')).toBeOnTheScreen();
  await user.press(screen.getByTestId('take-photo'));
  expect(await screen.findByLabelText('Work photo')).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo')); // cancelled
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery')); // cancelled
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  await user.press(screen.getByRole('link', { name: /Note/ }));
  await user.type(screen.getByLabelText('Note'), 'Drip line checked');
  await user.press(screen.getByTestId('save'));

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
  // Home offers Undo for it once.
  expect(takeJustSaved()).toEqual({ clientId: 'client-1', label: 'Weeding · Okra Field, Irrigation' });
  // Remembered for "Same as yesterday" tomorrow.
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem(LAST)) as string)).toEqual({ date: '2026-11-29', lines }));
});

test('asks to pick the work first (Save and More work)', async () => {
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByTestId('save'));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  expect(screen.queryByText(/Pick the work first/)).not.toBeOnTheScreen();
  await user.press(screen.getByRole('link', { name: /More work/ }));
  await user.press(screen.getByRole('link', { name: /More work/ }));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
});

test('a note alone can be saved (but not nothing); without history, back goes home', async () => {
  router.canGoBack.mockReturnValue(false);
  mockLocation.mockResolvedValue(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByTestId('save'));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
  await user.press(screen.getByRole('link', { name: /Note/ }));
  await user.type(screen.getByLabelText('Note'), 'Rain all day, no work');
  await user.press(screen.getByTestId('save'));
  expect(mockEnqueue.mock.calls[0][0]).toEqual({
    by: 'w1',
    payload: { activityDate: '2026-11-29', clientId: 'client-1', lines: [], description: 'Rain all day, no work' },
    photos: [],
    queuedAt: expect.any(String),
  });
  expect(takeJustSaved()).toEqual({ clientId: 'client-1', label: 'Note' });
  expect(router.replace).toHaveBeenCalledWith('/home');
  expect(await AsyncStorage.getItem(LAST)).toBeNull();
});

test('Back leaves', async () => {
  await render(<AddWorkScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});

test('a very long day gets a picture check: Change keeps the form, Yes saves', async () => {
  const user = userEvent.setup();
  mockPick.mockResolvedValueOnce({ uri: 'file:///p.jpg', mimeType: 'image/jpeg' });
  await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  for (let i = 0; i < 16; i += 1) await user.press(screen.getByRole('button', { name: 'More hours' }));
  await user.press(screen.getByTestId('save'));
  expect(screen.queryByText(/Photos:/)).not.toBeOnTheScreen();
  await user.press(screen.getByTestId('check-change'));
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  await screen.findByLabelText('Work photo');
  await user.press(screen.getByTestId('save'));
  expect(screen.getByTestId('entry-check')).toBeOnTheScreen();
  expect(screen.getByText(/1 × 10 h = 10 h/)).toBeOnTheScreen();
  expect(screen.getByText(/Photos: 1/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-change'));
  expect(screen.queryByTestId('entry-check')).not.toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
  await user.press(screen.getByTestId('save'));
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue.mock.calls[0][0].payload.lines).toEqual([{ activityTypeId: '2', workerCount: 1, hoursEach: 10 }]);
});

test('opens with the usual field and hours; "Same as yesterday" fills it all in one tap, leaving out work the farm no longer has', async () => {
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
  expect(await screen.findByText('कल जैसा · Same as yesterday')).toBeOnTheScreen();
  expect(screen.getByText('Weeding · Okra Field, Irrigation')).toBeOnTheScreen();
  await user.press(screen.getByTestId('same-as-last'));
  // The first line fills the form, the rest are listed above it.
  expect(screen.getByRole('button', { name: 'Weeding' })).toBeSelected();
  expect(screen.getByRole('button', { name: 'Okra Field' })).toBeSelected();
  expect(screen.getByText(/= 12 कुल घंटे · labour-hours/)).toBeOnTheScreen();
  expect(screen.getByText('2 h')).toBeOnTheScreen();
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();

  await user.press(screen.getByRole('button', { name: 'Remove line 1' }));
  await user.press(screen.getByTestId('save'));
  expect(mockEnqueue.mock.calls[0][0].payload.lines).toEqual([{ activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 4 }]);
  expect(mockEnqueue.mock.calls[0][0].label).toBe('Weeding · Okra Field');
});

test('without tapping "Same as", a new entry starts on the usual field and hours', async () => {
  await AsyncStorage.setItem(LAST, JSON.stringify({ date: '2026-11-28', lines: [{ activityTypeId: '2', zoneId: '8', workerCount: 3, hoursEach: 5 }] }));
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await screen.findByTestId('same-as-last');
  expect(screen.getByRole('button', { name: 'Vegetable Beds' })).toBeSelected();
  await user.press(screen.getByRole('button', { name: 'Irrigation' }));
  await user.press(screen.getByTestId('save'));
  expect(mockEnqueue.mock.calls[0][0].payload.lines).toEqual([{ activityTypeId: '1', zoneId: '8', workerCount: 1, hoursEach: 5 }]);
});

test('no repeat card when none of last time\'s work is left', async () => {
  await AsyncStorage.setItem(LAST, JSON.stringify({ date: '2026-11-20', lines: [{ activityTypeId: '99', workerCount: 1, hoursEach: 1 }] }));
  await render(<AddWorkScreen />);
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByTestId('same-as-last')).not.toBeOnTheScreen();
});

test('lines show "Work" for an activity type that has since disappeared; no Where without fields', async () => {
  const user = userEvent.setup();
  const r = await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByRole('link', { name: /More work/ }));
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [] }, error: null, refresh });
  await r.rerender(<AddWorkScreen />);
  expect(screen.getByText(/^Work 1/)).toBeOnTheScreen();
  expect(screen.queryByText(/Where\?/)).not.toBeOnTheScreen();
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
  expect(screen.getByText('क्या काम किया?')).toBeOnTheScreen();
  setCurrentLang('both');
});

test('an Owner viewing as a worker is told nothing is saved', async () => {
  setPreviewing(true);
  try {
    const user = userEvent.setup();
    await render(<AddWorkScreen />);
    await user.press(screen.getByRole('button', { name: 'Weeding' }));
    await user.press(screen.getByTestId('save'));
    expect(await screen.findByText(PREVIEW_ONLY)).toBeOnTheScreen();
    expect(mockEnqueue).not.toHaveBeenCalled();
  } finally {
    setPreviewing(false);
  }
});

test('a voice note goes with the entry and shows in the picture check', async () => {
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  for (let i = 0; i < 16; i += 1) await user.press(screen.getByRole('button', { name: 'More hours' }));
  await user.press(screen.getByTestId('voice-record'));
  await user.press(screen.getByTestId('voice-stop'));
  await screen.findByTestId('voice-note');
  await user.press(screen.getByTestId('save'));
  expect(within(screen.getByTestId('entry-check')).getByText(/Voice note/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue.mock.calls[0][0].photos).toEqual([expect.objectContaining({ mimeType: 'audio/mp4' })]);
});

test('a voice note alone can be saved', async () => {
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByTestId('voice-record'));
  await user.press(screen.getByTestId('voice-stop'));
  await screen.findByTestId('voice-note');
  await user.press(screen.getByTestId('save'));
  expect(mockEnqueue.mock.calls[0][0].payload.lines).toEqual([]);
  expect(mockEnqueue.mock.calls[0][0].photos).toHaveLength(1);
});
