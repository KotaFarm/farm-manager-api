import { fireEvent, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rememberCropPick } from '../../src/lib/cropSuggest';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { enqueue } from '../../src/lib/outbox';
import { takeJustSaved } from '../../src/lib/justSaved';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import AddHarvestScreen from '../../src/app/add-harvest';
import { PREVIEW_ONLY, setPreviewing } from '../../src/lib/preview';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn(), forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ newClientId: jest.fn(() => 'client-1'), pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })), VOICE_MAX_SECONDS: 30, keepVoice: jest.fn(async () => ({ uri: 'file:///docs/v.m4a', mimeType: 'audio/mp4', original: 'file:///docs/v.m4a', originalType: 'audio/mp4' })) });
});
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-11-29' }));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), yesterdayISO: () => '2026-11-28' }));

const mockCatalog = useCatalog as jest.Mock;
const mockEnqueue = enqueue as jest.Mock;
const mockPick = pickPhoto as jest.Mock;

const crops = [
  { id: '17', name: 'Okra', localName: 'भिंडी' },
  { id: '15', name: 'Guava', localName: null, category: 'FRUIT' },
  { id: '30', name: 'Neem', localName: 'नीम', category: 'TREE' },
];
const refresh = jest.fn();

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  Object.assign(state, { ready: true, session });
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [], crops }, error: null, refresh });
});

test('needs a login', async () => {
  state.session = null;
  await render(<AddHarvestScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
});

test('a reload waits for the saved login instead of sending the worker away', async () => {
  state.ready = false;
  state.session = null;
  await render(<AddHarvestScreen />);
  expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
});

test('loading, and a load error with retry', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh });
  const { rerender } = await render(<AddHarvestScreen />);
  expect(screen.queryByText('Which crop?')).not.toBeOnTheScreen();
  mockCatalog.mockReturnValue({ catalog: null, error: 'No internet connection', refresh });
  await rerender(<AddHarvestScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: /Try again/ }));
  expect(refresh).toHaveBeenCalled();
});

test('asks for the crop and the weight before saving', async () => {
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.press(screen.getByTestId('save-harvest'));
  expect(screen.getByText(/Pick the crop first/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(screen.getByText(/Enter the weight/)).toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
});

const pad = async (user: ReturnType<typeof userEvent.setup>, keys: string) => {
  for (const k of keys) await user.press(screen.getByRole('button', { name: k === '.' ? 'Point' : k === '<' ? 'Delete digit' : k }));
};

test('saves a full harvest to the outbox and goes back; Home offers Undo', async () => {
  const user = userEvent.setup();
  mockPick.mockResolvedValueOnce({ uri: 'file:///h.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
  await render(<AddHarvestScreen />);
  expect(screen.getByText('भिंडी')).toBeOnTheScreen();
  // Each crop tile has a picture for workers who can't read: an emoji, or a drawing (okra has no emoji).
  expect(screen.getByTestId('crop-icon-15')).toHaveTextContent('🍏');
  expect(screen.getByTestId('crop-icon-17').props.source).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Neem' })).not.toBeOnTheScreen();
  // Few crops: no search box needed.
  expect(screen.queryByLabelText('Search crop')).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await pad(user, '1.5');
  expect(screen.getByLabelText('Weight 1.5 kg')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Grade Medium' }));
  await user.press(screen.getByRole('button', { name: 'Grade High' }));
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByTestId('add-photo'));
  expect(screen.getByText(/Show the scale/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('take-photo'));
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  expect(screen.getByLabelText('Harvest photo')).toBeOnTheScreen();
  await user.press(screen.getByRole('link', { name: /Note/ }));
  await user.type(screen.getByLabelText('Note'), 'Tender pods');
  await user.press(screen.getByTestId('save-harvest'));
  expect(mockEnqueue).toHaveBeenCalledWith({
    by: 'w1',
    kind: 'harvest',
    label: 'Okra · 1.5 kg',
    payload: { harvestDate: '2026-11-28', clientId: 'client-1', cropId: '17', weightKg: 1.5, quality: 'HIGH', notes: 'Tender pods' },
    photos: [{ uri: 'file:///h.jpg', mimeType: 'image/jpeg' }],
    queuedAt: expect.any(String),
  });
  expect(takeJustSaved()).toEqual({ clientId: 'client-1', label: 'Okra · 1.5 kg' });
  expect(router.back).toHaveBeenCalled();
});

test('pad corrections, grade tapped off, a photo removed, and back to Home when there is no history', async () => {
  const user = userEvent.setup();
  router.canGoBack.mockReturnValueOnce(false);
  mockPick.mockResolvedValueOnce({ uri: 'file:///h.jpg', mimeType: 'image/jpeg' });
  await render(<AddHarvestScreen />);
  await user.press(screen.getByRole('button', { name: 'Guava' }));
  await pad(user, '9<2.25');
  await user.press(screen.getByRole('button', { name: 'Grade Low' }));
  await user.press(screen.getByRole('button', { name: 'Grade Low' }));
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByRole('button', { name: 'Today' }));
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  await user.press(await screen.findByRole('button', { name: 'Remove harvest photo' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(mockEnqueue.mock.calls[0][0].payload).toEqual({ harvestDate: '2026-11-29', clientId: 'client-1', cropId: '15', weightKg: 2.25 });
  expect(mockEnqueue.mock.calls[0][0].photos).toEqual([]);
  expect(router.replace).toHaveBeenCalledWith('/home');
});

test('a weight far above the usual warns and asks with pictures before saving', async () => {
  await AsyncStorage.clear();
  // This worker's recent harvests (saved by home) make Okra's usual 6 kg.
  await AsyncStorage.setItem('farmwork.read.myHarvests.f1.w1', JSON.stringify([
    { id: 'h1', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-27', weightKg: 6 },
  ]));
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Okra' });
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await pad(user, '42');
  expect(screen.getByTestId('kg-warning')).toHaveTextContent(/Usually about 6 kg/);
  await user.press(screen.getByRole('button', { name: 'Grade High' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(screen.getByTestId('entry-check')).toBeOnTheScreen();
  expect(within(screen.getByTestId('entry-check')).getByText(/42 kg$/)).toBeOnTheScreen();
  expect(within(screen.getByTestId('entry-check')).getByText(/High/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-change'));
  await pad(user, '<');
  expect(screen.queryByTestId('kg-warning')).not.toBeOnTheScreen();
  await pad(user, '0');
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(within(screen.getByTestId('entry-check')).getByText(/Yesterday/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue.mock.calls[0][0].payload.weightKg).toBe(40);
  // The pick is remembered with its kg.
  await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('farmwork.read.cropPicks.worker.w1')) as string)[0]).toEqual({ cropId: '17', date: '2026-11-28', kg: 40 }));
});

test('a harvest someone else saved today warns with their name', async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('farmwork.read.farmHarvests.f1.w1', JSON.stringify([
    { id: 'h9', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-29T00:00:00.000Z', weightKg: 5, enteredByLabel: 'Prabha', mine: false },
    { id: 'h8', crop: { id: '15', name: 'Guava' }, harvestDate: '2026-11-29T00:00:00.000Z', weightKg: 2, enteredByLabel: 'Ramesh', mine: true },
  ]));
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.press(await screen.findByRole('button', { name: 'Okra' }));
  await pad(user, '5');
  await user.press(screen.getByTestId('save-harvest'));
  expect(within(screen.getByTestId('entry-check')).getByText(/Prabha has already saved 5 kg of this crop today/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue).toHaveBeenCalled();
});

test('without history, more than BIG_KG warns', async () => {
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.press(screen.getByRole('button', { name: 'Guava' }));
  await pad(user, '60');
  expect(screen.getByTestId('kg-warning')).toBeOnTheScreen();
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g2.jpg', mimeType: 'image/jpeg' }]);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByRole('button', { name: 'Close' })); // tap outside the sheet
  expect(screen.queryByTestId('photo-sheet')).not.toBeOnTheScreen();
  await user.press(screen.getByTestId('add-photo'));
  // Android's back button closes it too.
  await fireEvent(screen.getByTestId('photo-sheet'), 'requestClose');
  expect(screen.queryByTestId('photo-sheet')).not.toBeOnTheScreen();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  await user.press(screen.getByTestId('save-harvest'));
  const check = within(screen.getByTestId('entry-check'));
  expect(check.getByText(/^Guava/)).toBeOnTheScreen();
  expect(check.getByText(/· Today$/)).toBeOnTheScreen();
  expect(check.getByText(/Photos: 2/)).toBeOnTheScreen();
});

test('says when the farm has no crops', async () => {
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [], crops: [] }, error: null, refresh });
  await render(<AddHarvestScreen />);
  expect(screen.getByText(/No crops yet/)).toBeOnTheScreen();
});

test('crops picked on this phone come first next time; the rest wait behind "All crops"', async () => {
  await AsyncStorage.clear(); // earlier tests saved picks too
  await rememberCropPick('worker.w1', { cropId: '15', date: '2026-11-29' });
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  expect(await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Guava' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Okra' })).not.toBeOnTheScreen();
  await user.press(screen.getByRole('link', { name: /All crops \(1\)/ }));
  expect(screen.getByRole('button', { name: 'Okra' })).toBeOnTheScreen();
  expect(screen.queryByRole('link', { name: /All crops/ })).not.toBeOnTheScreen();
});

test('every crop is a recent one: no "All crops" line', async () => {
  await AsyncStorage.clear();
  await rememberCropPick('worker.w1', { cropId: '15', date: '2026-11-29' });
  await rememberCropPick('worker.w1', { cropId: '17', date: '2026-11-29' });
  await render(<AddHarvestScreen />);
  expect(await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Okra' })).toBeOnTheScreen();
  expect(screen.queryByText(/All crops/)).not.toBeOnTheScreen();
});

test('many crops: a search box finds them by English or Hindi name', async () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, name: `Crop ${i}`, localName: null }));
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [], crops: [...crops, ...many] }, error: null, refresh });
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.type(screen.getByLabelText('Search crop'), 'भिं');
  expect(screen.getByRole('button', { name: 'Okra' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Crop 1' })).not.toBeOnTheScreen();
  await user.clear(screen.getByLabelText('Search crop'));
  await user.type(screen.getByLabelText('Search crop'), 'zzz');
  expect(screen.getByText(/No crop matches/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByRole('button', { name: 'Crop 1' })).toBeOnTheScreen();
});

test('harvest photos from the gallery; cancel adds none', async () => {
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g2.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  expect(screen.getByText(/Add another photo/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  expect(screen.getAllByLabelText('Harvest photo')).toHaveLength(2);
});

test("a new phone still sees the farm's busy crops first", async () => {
  mockCatalog.mockReturnValue({
    catalog: { zones: [], activityTypes: [], crops: [{ ...crops[0], recentHarvests: 0 }, { ...crops[1], recentHarvests: 7 }] },
    error: null,
    refresh,
  });
  await render(<AddHarvestScreen />);
  expect(within(screen.getByTestId('recent-crops')).getByRole('button', { name: 'Guava' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Okra' })).not.toBeOnTheScreen();
  expect(screen.getByRole('link', { name: /All crops \(1\)/ })).toBeOnTheScreen();
});

test('an Owner viewing as a worker is told nothing is saved', async () => {
  setPreviewing(true);
  try {
    const user = userEvent.setup();
    await render(<AddHarvestScreen />);
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    for (const k of '2') await user.press(screen.getByRole('button', { name: k }));
    await user.press(screen.getByTestId('save-harvest'));
    expect(await screen.findByText(PREVIEW_ONLY)).toBeOnTheScreen();
    expect(mockEnqueue).not.toHaveBeenCalled();
  } finally {
    setPreviewing(false);
  }
});

test('a harvest that looks saved already (same crop, day, about the same kg) asks before saving', async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('farmwork.read.myHarvests.f1.w1', JSON.stringify([
    { id: 'h1', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-29T00:00:00.000Z', weightKg: 5 },
    { id: 'h2', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-28T00:00:00.000Z', weightKg: 5 },
    { id: 'h3', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-20T00:00:00.000Z', weightKg: 5 },
  ]));
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Okra' });
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await pad(user, '5');
  expect(screen.queryByTestId('kg-warning')).not.toBeOnTheScreen();
  await user.press(screen.getByTestId('save-harvest'));
  expect(within(screen.getByTestId('entry-check')).getByText(/5 kg of this crop is already saved today/)).toBeOnTheScreen();
  expect(mockEnqueue).not.toHaveBeenCalled();
  await user.press(screen.getByTestId('check-change'));
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(within(screen.getByTestId('entry-check')).getByText(/already saved yesterday/)).toBeOnTheScreen();
  // Still a new harvest: save anyway.
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue.mock.calls[0][0].payload.weightKg).toBe(5);
});

test('a different weight the same day saves without asking', async () => {
  await AsyncStorage.clear();
  await AsyncStorage.setItem('farmwork.read.myHarvests.f1.w1', JSON.stringify([
    { id: 'h1', crop: { id: '17', name: 'Okra' }, harvestDate: '2026-11-29T00:00:00.000Z', weightKg: 5 },
  ]));
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Okra' });
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await pad(user, '9');
  await user.press(screen.getByTestId('save-harvest'));
  expect(screen.queryByTestId('entry-check')).not.toBeOnTheScreen();
  expect(mockEnqueue).toHaveBeenCalled();
});

test('a voice note rides with the harvest and shows in the picture check', async () => {
  const user = userEvent.setup();
  await render(<AddHarvestScreen />);
  await user.press(await screen.findByRole('button', { name: 'Okra' }));
  await pad(user, '99');
  await user.press(screen.getByTestId('voice-record'));
  await user.press(screen.getByTestId('voice-stop'));
  await screen.findByTestId('voice-note');
  await user.press(screen.getByTestId('save-harvest'));
  expect(within(screen.getByTestId('entry-check')).getByText(/Voice note/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('check-yes'));
  expect(mockEnqueue.mock.calls[0][0].photos).toEqual([expect.objectContaining({ mimeType: 'audio/mp4' })]);
});
