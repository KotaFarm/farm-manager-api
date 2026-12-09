import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { PhotoAdd, SHEET_GONE_MAX_MS } from '../../src/components/PhotoAdd';
import { pickFromGallery, pickMedia, pickPhoto, recordVideo } from '../../src/lib/device';
import { modalDismiss } from '../mocks/modal';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/outbox', () => ({ forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ VIDEO_MAX_SECONDS: 30, pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});

const g1 = { uri: 'file:///g1.jpg', mimeType: 'image/jpeg' };

afterEach(() => {
  modalDismiss.auto = true;
  Platform.OS = 'ios';
  jest.useRealTimers();
  jest.clearAllMocks();
});

test('iPhone: the gallery opens only once the sheet has gone', async () => {
  let pickedWhileOpen: boolean | null = null;
  (pickFromGallery as jest.Mock).mockImplementation(async () => {
    pickedWhileOpen = screen.queryByTestId('photo-sheet') !== null;
    return [g1];
  });
  const onChange = jest.fn();
  const user = userEvent.setup();
  await render(<PhotoAdd photos={[]} onChange={onChange} />);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith([g1]));
  expect(pickedWhileOpen).toBe(false);
});

test("iPhone: if the sheet never says it's gone, the camera opens anyway", async () => {
  modalDismiss.auto = false;
  jest.useFakeTimers();
  (pickPhoto as jest.Mock).mockResolvedValue(g1);
  const onChange = jest.fn();
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  await render(<PhotoAdd photos={[]} onChange={onChange} />);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  expect(pickPhoto).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(SHEET_GONE_MAX_MS);
  });
  await waitFor(() => expect(onChange).toHaveBeenCalledWith([g1]));
});

test('Android and web open the picker straight away', async () => {
  Platform.OS = 'android';
  modalDismiss.auto = false;
  (pickPhoto as jest.Mock).mockResolvedValue(null);
  const onChange = jest.fn();
  const user = userEvent.setup();
  await render(<PhotoAdd photos={[]} onChange={onChange} />);
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('take-photo'));
  expect(pickPhoto).toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

test('iPhones have no "Record video" yet (no microphone permission in the installed builds); the gallery takes videos', async () => {
  const user = userEvent.setup();
  await render(<PhotoAdd photos={[]} onChange={jest.fn()} />);
  await user.press(screen.getByTestId('add-photo'));
  expect(screen.queryByTestId('record-video')).toBeNull();
  expect(screen.getByTestId('from-gallery')).toBeTruthy();
});

test('record a video: it shows as a video thumbnail; one too long or too big is left out with a line saying so', async () => {
  Platform.OS = 'android';
  const v = { uri: 'file:///v.mp4', mimeType: 'video/mp4' };
  (recordVideo as jest.Mock).mockResolvedValueOnce({ picked: [v], skipped: 0 });
  const onChange = jest.fn();
  const user = userEvent.setup();
  const view = await render(<PhotoAdd photos={[]} onChange={onChange} label="Work photo" />);
  await user.press(screen.getByTestId('add-photo'));
  expect(screen.getByText(/Add a photo or video/)).toBeTruthy();
  await user.press(screen.getByTestId('record-video'));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith([v]));
  await view.rerender(<PhotoAdd photos={[v]} onChange={onChange} label="Work photo" />);
  expect(screen.getByLabelText('Work photo, video')).toBeTruthy();

  (recordVideo as jest.Mock).mockResolvedValueOnce({ picked: [], skipped: 1 });
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('record-video'));
  expect(await screen.findByText(/A video was left out/)).toBeTruthy();
  (pickMedia as jest.Mock).mockResolvedValueOnce({ picked: [], skipped: 2 });
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  expect(await screen.findByText(/2 videos were left out/)).toBeTruthy();
  (pickMedia as jest.Mock).mockResolvedValueOnce({ picked: [], skipped: 0 });
  await user.press(screen.getByTestId('add-photo'));
  await user.press(screen.getByTestId('from-gallery'));
  await waitFor(() => expect(screen.queryByTestId('video-skipped')).toBeNull());
});
