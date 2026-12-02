import { render, screen, userEvent } from '@testing-library/react-native';
import { PhotoStrip } from '../../src/components/Photos';
import { useShownUri } from '../../src/lib/photoFiles';

jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: jest.fn((u: string) => (u.startsWith('idb:gone') ? undefined : u)) }));

test('nothing to show: no strip', async () => {
  await render(<PhotoStrip uris={[]} />);
  expect(screen.queryByLabelText(/open/)).toBeNull();
});

test('tap a photo to see it full screen, move between photos, and close', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://p/2.jpg', 'idb:gone']} label="Harvest photo" size={56} />);
  await userEvent.press(screen.getByLabelText('Harvest photo 2 of 3, open'));
  expect(screen.getByTestId('photo-viewer')).toBeTruthy();
  expect(screen.getByText('2 / 3')).toBeTruthy();
  await userEvent.press(screen.getByLabelText('Next photo'));
  expect(screen.getByText('3 / 3')).toBeTruthy();
  await userEvent.press(screen.getByLabelText('Previous photo'));
  await userEvent.press(screen.getByLabelText('Previous photo'));
  expect(screen.getByText('1 / 3')).toBeTruthy();
  await userEvent.press(screen.getByLabelText('Close photo'));
  expect(screen.queryByTestId('photo-viewer')).toBeNull();
  expect(useShownUri).toHaveBeenCalledWith('idb:gone');
});

test('one photo: no previous / next', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg']} />);
  await userEvent.press(screen.getByLabelText('Photo 1 of 1, open'));
  expect(screen.queryByLabelText('Next photo')).toBeNull();
});
