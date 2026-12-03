import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { PhotoAdd, SHEET_GONE_MAX_MS } from '../../src/components/PhotoAdd';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { modalDismiss } from '../mocks/modal';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/outbox', () => ({ forgetPhotos: jest.fn() }));
jest.mock('../../src/lib/device', () => ({ pickPhoto: jest.fn(), pickFromGallery: jest.fn() }));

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
