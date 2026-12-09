import { render, screen, userEvent } from '@testing-library/react-native';
import OwnerPhotoUpdateScreen from '../../src/app/owner-photo-update';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { forgetPhotos } from '../../src/lib/outbox';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/outbox', () => ({ forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-12-02' }));
const mockWork = { catalog: { zones: [{ id: '7', name: 'Okra Field', crop: null }], activityTypes: [] } as unknown, add: jest.fn() };
jest.mock('../../src/lib/useOwnerWork', () => ({ useOwnerWork: () => mockWork }));

const mockPick = pickPhoto as jest.Mock;
const one = { uri: 'file:///1.jpg', mimeType: 'image/jpeg' };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  mockWork.catalog = { zones: [{ id: '7', name: 'Okra Field', crop: null }], activityTypes: [] };
  mockWork.add.mockResolvedValue(null);
  router.canGoBack.mockReturnValue(true);
});

test('waits for the saved sign-in, then needs one', async () => {
  ownerState.ready = false;
  const r = await render(<OwnerPhotoUpdateScreen />);
  expect(screen.queryByText(/^redirect:/)).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<OwnerPhotoUpdateScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('asks for a photo first; photos, field and note go out as a photo update with the field as caption', async () => {
  const user = userEvent.setup();
  mockPick.mockResolvedValueOnce(one).mockResolvedValueOnce(null);
  await render(<OwnerPhotoUpdateScreen />);
  expect(screen.queryByTestId('mode-badge')).toBeNull(); // an Owner has no role chip
  await user.press(screen.getByTestId('send-photo-update'));
  expect(screen.getByText('Take at least one photo')).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo')); // cancelled
  expect(screen.queryByText('Take at least one photo')).toBeNull();
  await user.press(screen.getByText('Okra Field'));
  await user.type(screen.getByLabelText('Note'), 'Soil dry');
  await user.press(screen.getByTestId('send-photo-update'));
  expect(mockWork.add).toHaveBeenCalledWith(
    { lines: [], note: 'Soil dry', photos: [{ ...one, caption: 'Okra Field' }], label: 'Photo update · Okra Field' },
    '2026-12-02',
    null,
  );
  expect(router.back).toHaveBeenCalled();
});

test('no field: plain label; a refusal stays on the form; remove a photo; back forgets photos', async () => {
  const user = userEvent.setup();
  mockWork.catalog = null;
  mockWork.add.mockResolvedValueOnce('Not allowed');
  mockPick.mockResolvedValueOnce(one).mockResolvedValueOnce({ uri: 'file:///2.jpg', mimeType: 'image/jpeg' });
  await render(<OwnerPhotoUpdateScreen />);
  expect(screen.queryByText('Which field? (optional)')).toBeNull();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  await user.press(screen.getByTestId('send-photo-update'));
  expect(mockWork.add).toHaveBeenCalledWith({ lines: [], note: '', photos: [one], label: 'Photo update' }, '2026-12-02', null);
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  await user.press(screen.getAllByRole('button', { name: 'Remove photo' })[0]);
  expect(forgetPhotos).toHaveBeenCalledWith([one]);
  router.canGoBack.mockReturnValue(false);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(forgetPhotos).toHaveBeenLastCalledWith([{ uri: 'file:///2.jpg', mimeType: 'image/jpeg' }]);
  expect(router.replace).toHaveBeenCalledWith('/photos');
});

test('photos from the gallery, several at once; cancel adds none', async () => {
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g2.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  await render(<OwnerPhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('from-gallery'));
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('from-gallery'));
  expect(screen.getAllByLabelText('Photo')).toHaveLength(2);
});
