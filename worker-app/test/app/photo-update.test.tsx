import { render, screen, userEvent } from '@testing-library/react-native';
import PhotoUpdateScreen from '../../src/app/photo-update';
import { currentLocation, pickFromGallery, pickPhoto } from '../../src/lib/device';
import { setCurrentLang } from '../../src/lib/lang';
import { enqueue, forgetPhotos } from '../../src/lib/outbox';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import { PREVIEW_ONLY, setPreviewing } from '../../src/lib/preview';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn(), forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ newClientId: () => 'client-1', pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })), currentLocation: jest.fn(), VOICE_MAX_SECONDS: 30, keepVoice: jest.fn(async () => ({ uri: 'file:///docs/v.m4a', mimeType: 'audio/mp4', original: 'file:///docs/v.m4a', originalType: 'audio/mp4' })) });
});
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-12-02' }));

const mockCatalog = useCatalog as jest.Mock;
const mockPick = pickPhoto as jest.Mock;
const zones = [{ id: '7', name: 'Okra Field', crop: null }];

beforeEach(() => {
  jest.clearAllMocks();
  setCurrentLang('en');
  Object.assign(state, { ready: true, session });
  mockCatalog.mockReturnValue({ catalog: { zones, activityTypes: [] }, error: null, refresh: jest.fn() });
  (currentLocation as jest.Mock).mockResolvedValue(null);
  router.canGoBack.mockReturnValue(true);
});

test('needs a login', async () => {
  state.session = null;
  await render(<PhotoUpdateScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
});

test('a reload waits for the saved login instead of sending the worker away', async () => {
  state.ready = false;
  state.session = null;
  await render(<PhotoUpdateScreen />);
  expect(screen.queryByText(/redirect:/)).not.toBeOnTheScreen();
});

test('asks for a photo before sending', async () => {
  await render(<PhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('send-photo-update'));
  expect(screen.getByText('Take at least one photo or speak a note')).toBeOnTheScreen();
  expect(enqueue).not.toHaveBeenCalled();
});

test('photos, a field and a note go to the outbox as a photo update; the field is each photo caption', async () => {
  mockPick.mockResolvedValueOnce({ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null).mockResolvedValueOnce({ uri: 'file:///2.jpg', mimeType: 'image/jpeg' });
  await render(<PhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo'));
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo')); // cancelled
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo'));
  await userEvent.press(screen.getByText('Okra Field'));
  await userEvent.type(screen.getByLabelText('Note'), 'Soil dry');
  await userEvent.press(screen.getByTestId('send-photo-update'));
  expect(enqueue).toHaveBeenCalledWith({
    payload: { activityDate: '2026-12-02', clientId: 'client-1', lines: [], description: 'Soil dry' },
    photos: [
      { uri: 'file:///1.jpg', mimeType: 'image/jpeg', caption: 'Okra Field' },
      { uri: 'file:///2.jpg', mimeType: 'image/jpeg', caption: 'Okra Field' },
    ],
    queuedAt: expect.any(String),
    by: 'w1',
    label: 'Photo update · Okra Field',
  });
  expect(router.back).toHaveBeenCalled();
});

test('no field: plain photo update; a removed photo is deleted from the phone', async () => {
  mockPick.mockResolvedValueOnce({ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce({ uri: 'file:///2.jpg', mimeType: 'image/jpeg' });
  await render(<PhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo'));
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo'));
  await userEvent.press(screen.getAllByLabelText('Remove photo')[0]);
  expect(forgetPhotos).toHaveBeenCalledWith([{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }]);
  await userEvent.press(screen.getByTestId('send-photo-update'));
  expect((enqueue as jest.Mock).mock.calls[0][0]).toMatchObject({ photos: [{ uri: 'file:///2.jpg', mimeType: 'image/jpeg' }], label: 'Photo update' });
});

test('going back drops the photos taken; no fields means no field picker; leaves to home without history', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh: jest.fn() });
  router.canGoBack.mockReturnValue(false);
  mockPick.mockResolvedValueOnce({ uri: 'file:///1.jpg', mimeType: 'image/jpeg' });
  await render(<PhotoUpdateScreen />);
  expect(screen.queryByText(/Which field/)).toBeNull();
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('take-photo'));
  await userEvent.press(screen.getByLabelText('Back'));
  expect(forgetPhotos).toHaveBeenCalledWith([{ uri: 'file:///1.jpg', mimeType: 'image/jpeg' }]);
  expect(router.replace).toHaveBeenCalledWith('/home');
});

test('several photos from the gallery at once; cancel adds none', async () => {
  (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g1.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g2.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
  await render(<PhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('from-gallery'));
  await userEvent.press(screen.getByTestId('add-photo'));
  await userEvent.press(screen.getByTestId('from-gallery'));
  expect(screen.getAllByLabelText('Photo')).toHaveLength(2);
});

test('an Owner viewing as a worker is told nothing is saved', async () => {
  setPreviewing(true);
  try {
    mockPick.mockResolvedValueOnce({ uri: 'file:///1.jpg', mimeType: 'image/jpeg' });
    await render(<PhotoUpdateScreen />);
    await userEvent.press(screen.getByTestId('add-photo'));
    await userEvent.press(screen.getByTestId('take-photo'));
    await userEvent.press(screen.getByTestId('send-photo-update'));
    expect(await screen.findByText(PREVIEW_ONLY)).toBeOnTheScreen();
    expect(enqueue).not.toHaveBeenCalled();
  } finally {
    setPreviewing(false);
  }
});

test('a voice note alone is enough; it carries the field like a photo; going back forgets it', async () => {
  await render(<PhotoUpdateScreen />);
  await userEvent.press(screen.getByTestId('voice-record'));
  await userEvent.press(screen.getByTestId('voice-stop'));
  await screen.findByTestId('voice-note');
  await userEvent.press(screen.getByText('Okra Field'));
  await userEvent.press(screen.getByTestId('send-photo-update'));
  expect((enqueue as jest.Mock).mock.calls[0][0].photos).toEqual([expect.objectContaining({ mimeType: 'audio/mp4', caption: 'Okra Field' })]);
  (enqueue as jest.Mock).mockClear();
  const again = await render(<PhotoUpdateScreen />);
  await userEvent.press(again.getAllByTestId('voice-record').at(-1) as never);
  await userEvent.press(again.getByTestId('voice-stop'));
  await again.findAllByTestId('voice-note');
  await userEvent.press(again.getAllByLabelText('Back').at(-1) as never);
  expect(forgetPhotos).toHaveBeenCalledWith([expect.objectContaining({ mimeType: 'audio/mp4' })]);
});
