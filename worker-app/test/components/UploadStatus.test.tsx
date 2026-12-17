import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Screen } from '../../src/components/ui';
import { OwnerUploads, UploadLine, UploadThumbs, photoState, uploadSummary } from '../../src/components/UploadStatus';
import { KEYS } from '../../src/lib/storage';
import { SENT_SHOW_MS, noteSent, outboxChanged, resetUploads, setPhotoUpload } from '../../src/lib/uploadStatus';
import type { PendingEntry, PendingPhoto } from '../../src/lib/outbox';

jest.mock('expo-router', () => require('../mocks/expo-router'));
const mockSend = jest.fn(async (..._a: unknown[]) => 0);
jest.mock('../../src/lib/ownerOutbox', () => ({ sendOwnerEntries: (...a: unknown[]) => mockSend(...a) }));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));

const ph = (n: number, extra: Partial<PendingPhoto> = {}): PendingPhoto => ({ uri: `file:///${n}.jpg`, mimeType: 'image/jpeg', ...extra });

beforeEach(async () => {
  resetUploads();
  mockSend.mockClear();
  await AsyncStorage.clear();
});

test('each photo says where it stands', async () => {
  setPhotoUpload('file:///2.jpg', { state: 'sending', progress: 0.42 });
  setPhotoUpload('file:///3.jpg', { state: 'failed' });
  setPhotoUpload('file:///5.jpg', { state: 'done' });
  const photos = [ph(1), ph(2), ph(3), ph(4, { uploadedUrl: 'https://s/4.jpg' }), ph(5), { uri: 'file:///v.mp4', mimeType: 'video/mp4' }, { uri: 'file:///n.m4a', mimeType: 'audio/mp4' }];
  await render(<UploadThumbs photos={photos} label="Work photo" />);
  expect(screen.getAllByTestId('upload-waiting')).toHaveLength(3);
  expect(screen.getByTestId('upload-sending')).toBeOnTheScreen();
  expect(screen.getByText('42%')).toBeOnTheScreen();
  expect(screen.getByTestId('upload-failed')).toBeOnTheScreen();
  expect(screen.getAllByTestId('upload-done')).toHaveLength(2);
  expect(screen.getByLabelText(/^Work photo, भेज रहे हैं · sending 42%/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/^Video, भेजना बाकी · waiting/)).toBeOnTheScreen();
  expect(screen.getByLabelText(/^Voice note, भेजना बाकी · waiting/)).toBeOnTheScreen();
  expect(uploadSummary(photos)).toMatchObject({ total: 7, done: 2, sending: 1, failed: 1 });
  expect(uploadSummary([]).progress).toBe(0);
  expect(photoState(ph(9))).toEqual({ state: 'waiting', progress: 0 });
});

test('the line under an entry: sending, failed (try again), uploaded, waiting', async () => {
  const onRetry = jest.fn();
  const photos = [ph(1), ph(2)];
  setPhotoUpload('file:///1.jpg', { state: 'sending', progress: 0.5 });
  await render(<UploadLine photos={photos} onRetry={onRetry} />);
  expect(screen.getByText(/Sending photos 0\/2/)).toBeOnTheScreen();
  expect(screen.getByLabelText('25% sent')).toBeOnTheScreen();
  expect(screen.queryByTestId('upload-retry')).toBeNull();

  await act(async () => setPhotoUpload('file:///1.jpg', { state: 'failed' }));
  expect(screen.getByText(/Photo not sent \(0\/2 sent\)/)).toBeOnTheScreen();
  await userEvent.press(screen.getByTestId('upload-retry'));
  expect(onRetry).toHaveBeenCalled();

  await act(async () => {
    setPhotoUpload('file:///1.jpg', { state: 'done' });
    setPhotoUpload('file:///2.jpg', { state: 'done' });
  });
  expect(screen.getByText(/Photos uploaded, saving/)).toBeOnTheScreen();

  await act(async () => resetUploads());
  expect(screen.getByText(/Waiting for signal/)).toBeOnTheScreen();
  expect(screen.queryByTestId('upload-retry')).toBeNull();
});

test('owner screens: English only, Try again when offline', async () => {
  const onRetry = jest.fn();
  await render(
    <Screen mode="owner">
      <UploadLine photos={[ph(1)]} offline onRetry={onRetry} />
    </Screen>,
  );
  expect(screen.getByText('Waiting for signal')).toBeOnTheScreen();
  await userEvent.press(screen.getByText('Try again'));
  expect(onRetry).toHaveBeenCalled();
});

const ownerEntry = (clientId: string, extra: Partial<PendingEntry> = {}): PendingEntry =>
  ({
    payload: { activityDate: '2026-12-14', clientId, lines: [] },
    photos: [ph(1), ph(2)],
    queuedAt: 'x',
    by: 'owner:f1',
    farmId: 'f1',
    label: 'Photo update · Okra Field',
    ...extra,
  }) as PendingEntry;

test('owner card: what waits with its photos, Try again sends, then "sent" for a while', async () => {
  jest.useFakeTimers();
  await AsyncStorage.setItem(
    KEYS.outbox,
    JSON.stringify([ownerEntry('a', { lastError: 'No internet connection' }), ownerEntry('b', { photos: [] }), ownerEntry('c', { stuck: true }), ownerEntry('d', { by: 'w1' })]),
  );
  const token = async () => 'tok';
  const onSent = jest.fn();
  await render(
    <Screen mode="owner">
      <OwnerUploads farmId="f1" token={token} onSent={onSent} />
    </Screen>,
  );
  expect(await screen.findByText('Photo update · Okra Field')).toBeOnTheScreen();
  expect(screen.getAllByTestId('upload-waiting')).toHaveLength(2);
  await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).press(screen.getByText('Try again'));
  expect(mockSend).toHaveBeenCalledWith(token, 'f1');

  await AsyncStorage.setItem(KEYS.outbox, JSON.stringify([]));
  await act(async () => {
    noteSent({ clientId: 'a', by: 'owner:f1', label: 'Photo update · Okra Field', photos: 2 });
    outboxChanged();
  });
  expect(await screen.findByText('Photo update · Okra Field sent · 2 photos')).toBeOnTheScreen();
  expect(onSent).toHaveBeenCalled();
  await act(async () => {
    noteSent({ clientId: 'e', by: 'owner:f1', label: 'Okra · 2 kg', photos: 1 });
  });
  expect(screen.getByText('Okra · 2 kg sent · 1 photo')).toBeOnTheScreen();
  await act(async () => {
    jest.advanceTimersByTime(SENT_SHOW_MS + 1);
  });
  expect(screen.queryByTestId('owner-uploads')).toBeNull();
  jest.useRealTimers();
});

test('owner card: nothing without a farm or with nothing waiting', async () => {
  await render(<OwnerUploads farmId={undefined} token={async () => 'tok'} />);
  expect(screen.queryByTestId('owner-uploads')).toBeNull();
});
