import { render, screen, userEvent, within } from '@testing-library/react-native';
import CropsScreen from '../../src/app/crops';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { ManagedCrop } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: {
  crops: ManagedCrop[] | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  addCrop: jest.Mock;
  updateCrop: jest.Mock;
  removeCrop: jest.Mock;
} = { crops: null, error: null, offline: false, refresh: jest.fn(), addCrop: jest.fn(), updateCrop: jest.fn(), removeCrop: jest.fn() };
jest.mock('../../src/lib/useCrops', () => ({ useCrops: () => mockData }));

const okra: ManagedCrop = { id: '5', name: 'Okra', localName: 'भिंडी', active: true, uses: 12, notes: 'Pusa Sawani, seed from Kota' };
const kiwi: ManagedCrop = { id: '6', name: 'Kiwi', localName: null, active: true, uses: 0 };
const mango: ManagedCrop = { id: '7', name: 'Mango', localName: 'आम', active: false, uses: 1 };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { crops: [okra, kiwi, mango], error: null, offline: false });
  mockData.addCrop.mockResolvedValue(null);
  mockData.updateCrop.mockResolvedValue(null);
  mockData.removeCrop.mockResolvedValue({ error: null, removed: 'hidden' });
});

const open = async (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.press(screen.getByRole('button', { name: new RegExp(`^${name}, `) }));

test('waits for the sign-in, and goes to the start screen when signed out', async () => {
  ownerState.ready = false;
  const first = await render(<CropsScreen />);
  expect(first.toJSON()).toBeNull();
  await first.unmount();
  ownerState.ready = true;
  ownerState.farm = null;
  await render(<CropsScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('lists crops with their Hindi names and use; hidden ones apart', async () => {
  await render(<CropsScreen />);
  expect(screen.getByText('Crops (2)')).toBeOnTheScreen();
  expect(screen.getByText('Hidden (1)')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Okra, Used in 12 records' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Kiwi, Not used yet' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Mango, Used in 1 record' })).toBeOnTheScreen();
  expect(screen.queryByPlaceholderText('Find a crop')).toBeNull();
});

test('Back goes to the More tab', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.replace).toHaveBeenCalledWith('/more');
});

test('loading, no signal, errors and an empty list', async () => {
  const user = userEvent.setup();
  mockData.crops = null;
  const r = await render(<CropsScreen />);
  expect(screen.queryByText(/^Crops \(/)).toBeNull();
  mockData.offline = true;
  await r.rerender(<CropsScreen />);
  expect(screen.queryByText(/^Crops \(/)).toBeNull();
  Object.assign(mockData, { offline: false, error: 'Not allowed', crops: [] });
  await r.rerender(<CropsScreen />);
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  expect(screen.getByText('No crops yet. Tap “+ Crop”.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Try again/ }));
  expect(mockData.refresh).toHaveBeenCalled();
});

test('a long list gets a search box (English or Hindi)', async () => {
  const user = userEvent.setup();
  mockData.crops = [okra, kiwi, mango, ...Array.from({ length: 9 }, (_, i) => ({ ...kiwi, id: `x${i}`, name: `Crop ${i}` }))];
  await render(<CropsScreen />);
  await user.type(screen.getByPlaceholderText('Find a crop'), 'भिं');
  expect(screen.getByText('Crops (1)')).toBeOnTheScreen();
  await user.type(screen.getByPlaceholderText('Find a crop'), 'zzz');
  expect(screen.getByText('No crop matches.')).toBeOnTheScreen();
  expect(screen.queryByText(/^Hidden/)).toBeNull();
});

test('adds a crop with its Hindi name', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  await user.press(screen.getByTestId('new-crop'));
  expect(screen.getByRole('button', { name: 'Add crop' })).toBeDisabled();
  await user.type(screen.getByLabelText('Crop name'), ' Guava ');
  await user.type(screen.getByLabelText('Hindi name'), 'अमरूद');
  await user.press(screen.getByRole('button', { name: 'Add crop' }));
  expect(mockData.addCrop).toHaveBeenCalledWith({ name: 'Guava', localName: 'अमरूद', description: '', localDescription: '', notes: '' });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Guava added./);
});

test('a refused add stays open with the reason', async () => {
  const user = userEvent.setup();
  mockData.addCrop.mockResolvedValueOnce('"Okra" is already on the list');
  await render(<CropsScreen />);
  await user.press(screen.getByTestId('new-crop'));
  await user.type(screen.getByLabelText('Crop name'), 'bhindi');
  await user.press(screen.getByRole('button', { name: 'Add crop' }));
  expect(screen.getByText('"Okra" is already on the list')).toBeOnTheScreen();
  expect(screen.queryByTestId('crop-notice')).toBeNull();
});

test('renames a crop: every record shows the new name', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  await open(user, 'Okra');
  expect(screen.getByText('Hindi: भिंडी')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.clear(screen.getByLabelText('Crop name'));
  await user.type(screen.getByLabelText('Crop name'), 'Lady Finger');
  await user.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(mockData.updateCrop).toHaveBeenCalledWith('5', { name: 'Lady Finger', localName: 'भिंडी', description: '', localDescription: '', notes: 'Pusa Sawani, seed from Kota' });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Saved. Every record shows “Lady Finger”./);
});

test('a refused rename shows why', async () => {
  const user = userEvent.setup();
  mockData.updateCrop.mockResolvedValueOnce('"Brinjal" is already on the list');
  await render(<CropsScreen />);
  await open(user, 'Kiwi');
  await user.type(screen.getByLabelText('Hindi name'), 'कीवी');
  await user.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByText('"Brinjal" is already on the list')).toBeOnTheScreen();
});

test('notes: shown on the list, added with a new crop, changed or cleared on edit', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  expect(screen.getByText('Pusa Sawani, seed from Kota')).toBeOnTheScreen();
  await user.press(screen.getByTestId('new-crop'));
  await user.type(screen.getByLabelText('Crop name'), 'Guava');
  await user.type(screen.getByLabelText('Crop notes'), ' Allahabad Safeda ');
  await user.press(screen.getByRole('button', { name: 'Add crop' }));
  expect(mockData.addCrop).toHaveBeenCalledWith({ name: 'Guava', localName: '', description: '', localDescription: '', notes: 'Allahabad Safeda' });
  await open(user, 'Kiwi');
  await user.type(screen.getByLabelText('Crop notes'), 'Hayward');
  await user.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('6', { name: 'Kiwi', localName: '', description: '', localDescription: '', notes: 'Hayward' });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Kiwi saved./);
  await open(user, 'Okra');
  await user.clear(screen.getByLabelText('Crop notes'));
  await user.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('5', { name: 'Okra', localName: 'भिंडी', description: '', localDescription: '', notes: '' });
});

test('removing a crop with records hides it, after saying so', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  await open(user, 'Okra');
  await user.press(screen.getByRole('button', { name: 'Remove crop' }));
  expect(screen.getByText(/has records, so it will be hidden, not deleted/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  await user.press(screen.getByRole('button', { name: 'Remove crop' }));
  await user.press(screen.getByRole('button', { name: 'Yes, hide it' }));
  expect(mockData.removeCrop).toHaveBeenCalledWith('5');
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Okra hidden. Its records keep it./);
});

test('removing an unused crop deletes it; a failure is shown', async () => {
  const user = userEvent.setup();
  mockData.removeCrop.mockResolvedValueOnce({ error: 'No internet connection' }).mockResolvedValueOnce({ error: null, removed: 'deleted' });
  await render(<CropsScreen />);
  await open(user, 'Kiwi');
  await user.press(screen.getByRole('button', { name: 'Remove crop' }));
  expect(screen.getByText("Kiwi isn't used anywhere, so it will be deleted.")).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Yes, delete it' }));
  expect(screen.getByText('No internet connection')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Yes, delete it' }));
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Kiwi deleted./);
});

test('a hidden crop can be shown again', async () => {
  const user = userEvent.setup();
  mockData.updateCrop.mockResolvedValueOnce('Not allowed');
  await render(<CropsScreen />);
  await open(user, 'Mango');
  expect(screen.getByText('Used in 1 record · hidden')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Show again' }));
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Show again' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('7', { active: true });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Mango is back on the lists./);
});

test('stock on the website: automatic, in stock or out of stock; a refusal is shown', async () => {
  const user = userEvent.setup();
  Object.assign(mockData, { crops: [{ ...okra, stockOverride: 'OUT_OF_STOCK' }, kiwi, mango] });
  const first = await render(<CropsScreen />);
  await open(user, 'Okra');
  expect(screen.getByRole('tab', { name: 'Out of stock' })).toBeSelected();
  mockData.updateCrop.mockResolvedValueOnce('Not allowed');
  await user.press(screen.getByRole('tab', { name: 'In stock' }));
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  await user.press(screen.getByRole('tab', { name: 'In stock' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('5', { stockOverride: 'AVAILABLE' });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Okra shows as in stock on the website./);
  await open(user, 'Okra');
  await user.press(screen.getByRole('tab', { name: 'Automatic' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('5', { stockOverride: null });
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Okra shows on the website from harvests and sales again./);
  await open(user, 'Kiwi');
  expect(screen.getByRole('tab', { name: 'Automatic' })).toBeSelected();
  await user.press(screen.getByRole('tab', { name: 'Out of stock' }));
  expect(screen.getByTestId('crop-notice')).toHaveTextContent(/Kiwi shows as out of stock on the website./);
  // A hidden crop isn't on the website: no stock switch.
  await open(user, 'Mango');
  expect(screen.queryByTestId('crop-stock')).toBeNull();
  await first.unmount();
});

test('closing a sheet keeps the list', async () => {
  const user = userEvent.setup();
  await render(<CropsScreen />);
  await open(user, 'Kiwi');
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  await user.press(screen.getByTestId('new-crop'));
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  expect(screen.getByText('Crops (2)')).toBeOnTheScreen();
});

test('a Viewer looks but cannot change', async () => {
  const user = userEvent.setup();
  ownerState.farm = { ...managerFarm, role: 'viewer' };
  await render(<CropsScreen />);
  expect(screen.queryByTestId('new-crop')).toBeNull();
  await open(user, 'Kiwi');
  expect(screen.getByTestId('crop-detail-6')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Crop name')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove crop' })).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  await open(user, 'Okra');
  expect(within(screen.getByTestId('crop-detail-5')).getByText('Pusa Sawani, seed from Kota')).toBeOnTheScreen();
});

test('no signal: the saved list with a grey line that tries again', async () => {
  const user = userEvent.setup();
  mockData.offline = true;
  await render(<CropsScreen />);
  expect(screen.getByText('Crops (2)')).toBeOnTheScreen();
  await user.press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
});

test('description and its Hindi: the Hindi box shows once there is a description', async () => {
  const user = userEvent.setup();
  mockData.crops = [{ ...okra, description: 'Tender pods', localDescription: 'नरम फलियाँ' }];
  await render(<CropsScreen />);
  await open(user, 'Okra');
  expect(screen.getByLabelText('Hindi description')).toHaveDisplayValue('नरम फलियाँ');
  await user.clear(screen.getByLabelText('Hindi description'));
  await user.type(screen.getByLabelText('Hindi description'), 'मुलायम');
  await user.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(mockData.updateCrop).toHaveBeenLastCalledWith('5', expect.objectContaining({ description: 'Tender pods', localDescription: 'मुलायम' }));
  await user.press(screen.getByTestId('new-crop'));
  expect(screen.queryByLabelText('Hindi description')).toBeNull();
  await user.type(screen.getByLabelText('Crop description'), 'Sweet');
  expect(screen.getByLabelText('Hindi description')).toBeOnTheScreen();
});

test('a Viewer sees the description and its Hindi', async () => {
  const user = userEvent.setup();
  ownerState.farm = { ...managerFarm, role: 'viewer' };
  mockData.crops = [{ ...okra, description: 'Tender pods', localDescription: 'नरम फलियाँ' }];
  await render(<CropsScreen />);
  await open(user, 'Okra');
  expect(screen.getByText('Tender pods')).toBeOnTheScreen();
  expect(screen.getByText('नरम फलियाँ')).toBeOnTheScreen();
});
