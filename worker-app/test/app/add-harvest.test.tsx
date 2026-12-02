import { render, screen, userEvent, within } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rememberCropPick } from '../../src/lib/cropSuggest';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { enqueue } from '../../src/lib/outbox';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import AddHarvestScreen from '../../src/app/add-harvest';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn() }));
jest.mock('../../src/lib/device', () => ({ newClientId: jest.fn(() => 'client-1'), pickPhoto: jest.fn(), pickFromGallery: jest.fn() }));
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

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, { ready: true, session });
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [], crops }, error: null, refresh });
});

test('needs a login', async () => {
  state.session = null;
  await render(<AddHarvestScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
});

test('loading, and a load error with retry', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh });
  const { rerender } = await render(<AddHarvestScreen />);
  expect(screen.queryByText('Which crop?')).not.toBeOnTheScreen();
  mockCatalog.mockReturnValue({ catalog: null, error: 'No internet connection', refresh });
  await rerender(<AddHarvestScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));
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

test('saves a full harvest to the outbox and goes back', async () => {
  const user = userEvent.setup();
  mockPick.mockResolvedValueOnce({ uri: 'file:///h.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
  await render(<AddHarvestScreen />);
  expect(screen.getByText('भिंडी')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Neem' })).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await user.press(screen.getByRole('button', { name: 'Add 1 kg' }));
  await user.press(screen.getByRole('button', { name: 'Add 0.5 kg' }));
  await user.press(screen.getByRole('button', { name: 'Grade Medium' }));
  await user.press(screen.getByRole('button', { name: 'Grade High' }));
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByRole('button', { name: 'Take photo' }));
  await user.press(screen.getByRole('button', { name: 'Take photo' }));
  expect(screen.getByLabelText('Harvest photo')).toBeOnTheScreen();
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
  expect(router.back).toHaveBeenCalled();
});

test('typed weight, grade tapped off, Clear, and back to Home when there is no history', async () => {
  const user = userEvent.setup();
  router.canGoBack.mockReturnValueOnce(false);
  await render(<AddHarvestScreen />);
  await user.press(screen.getByRole('button', { name: 'Guava' }));
  await user.type(screen.getByLabelText('Weight in kg'), '9');
  await user.press(screen.getByRole('button', { name: 'Clear weight' }));
  await user.type(screen.getByLabelText('Weight in kg'), '2,25');
  await user.press(screen.getByRole('button', { name: 'Grade Low' }));
  await user.press(screen.getByRole('button', { name: 'Grade Low' }));
  await user.press(screen.getByRole('button', { name: 'Yesterday' }));
  await user.press(screen.getByRole('button', { name: 'Today' }));
  await user.press(screen.getByTestId('save-harvest'));
  expect(mockEnqueue.mock.calls[0][0].payload).toEqual({ harvestDate: '2026-11-29', clientId: 'client-1', cropId: '15', weightKg: 2.25 });
  expect(router.replace).toHaveBeenCalledWith('/home');
});

test('says when the farm has no crops', async () => {
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [], crops: [] }, error: null, refresh });
  await render(<AddHarvestScreen />);
  expect(screen.getByText(/No crops yet/)).toBeOnTheScreen();
});

test('crops picked on this phone come first next time; the search box is always there', async () => {
  await AsyncStorage.clear(); // earlier tests saved picks too
  await rememberCropPick('worker.w1', { cropId: '15', date: '2026-11-29' });
  await render(<AddHarvestScreen />);
  expect(await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Guava' })).toBeOnTheScreen();
  expect(screen.getByText(/All crops/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Search crop')).toBeOnTheScreen();
});

test('every crop is a recent one: no "All crops" line', async () => {
  await AsyncStorage.clear();
  await rememberCropPick('worker.w1', { cropId: '15', date: '2026-11-29' });
  await rememberCropPick('worker.w1', { cropId: '17', date: '2026-11-29' });
  await render(<AddHarvestScreen />);
  expect(await within(await screen.findByTestId('recent-crops')).findByRole('button', { name: 'Okra' })).toBeOnTheScreen();
  expect(screen.queryByText(/All crops/)).not.toBeOnTheScreen();
});

test('harvest photos from the gallery; cancel adds none', async () => {
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g2.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  await render(<AddHarvestScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'From gallery' }));
  await userEvent.press(screen.getByRole('button', { name: 'From gallery' }));
  expect(screen.getAllByLabelText('Harvest photo')).toHaveLength(2);
});
