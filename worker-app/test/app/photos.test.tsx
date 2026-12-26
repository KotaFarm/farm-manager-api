import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import PhotosScreen, { PHOTO_PAGE, photoCaption } from '../../src/app/photos';
import { usePhotoFeed } from '../../src/lib/usePhotoFeed';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/usePhotoFeed', () => ({ usePhotoFeed: jest.fn() }));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
const mockFeed = usePhotoFeed as jest.Mock;

const item = (id: string, date: string, over = {}) => ({
  id, kind: 'work', url: `https://p/${id}.jpg`, caption: null, date, takenAt: null, by: 'Ramesh', title: 'Weeding', where: 'Okra Field', note: 'Soil dry', entryId: '1', ...over,
});
const feed = (over = {}) => ({ items: [item('a', '2026-12-02'), item('b', '2026-12-02', { where: null, title: 'Okra · 2 kg', note: null }), item('c', '2026-12-01')], from: '2026-11-03', error: null, offline: false, loadingOlder: false, refresh: jest.fn(), showOlder: jest.fn(), ...over });

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.ready = true;
  mockFeed.mockReturnValue(feed());
});

test('waits for sign-in; signed out goes home', async () => {
  ownerState.ready = false;
  const a = await render(<PhotosScreen />);
  expect(screen.queryByText('Photos')).toBeNull();
  await a.unmount();
  ownerState.ready = true;
  ownerState.farm = null;
  await render(<PhotosScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('photos by day; tap one for full screen with who, what and where; filter by kind; show older', async () => {
  const f = feed();
  mockFeed.mockReturnValue(f);
  await render(<PhotosScreen />);
  expect(screen.getAllByText('Okra Field')).toHaveLength(2);
  expect(screen.getByText('Okra · 2 kg')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Okra · 2 kg, by Ramesh. Open'));
  expect(screen.getByTestId('photo-viewer')).toBeOnTheScreen();
  expect(screen.getByText('2 / 3')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Close photo'));
  await userEvent.press(screen.getByText('Tree check'));
  expect(mockFeed).toHaveBeenLastCalledWith('tree', false);
  await userEvent.press(screen.getByText('All'));
  expect(mockFeed).toHaveBeenLastCalledWith(null, false);
  await userEvent.press(screen.getByTestId('show-older'));
  expect(f.showOlder).toHaveBeenCalled();
});

test('loading, offline, empty and error states', async () => {
  mockFeed.mockReturnValue(feed({ items: null, from: null }));
  const a = await render(<PhotosScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  await a.unmount();
  const off = feed({ items: null, from: null, offline: true });
  mockFeed.mockReturnValue(off);
  const b = await render(<PhotosScreen />);
  expect(screen.getByText('Shows when there is signal.')).toBeOnTheScreen();
  await userEvent.press(screen.getByTestId('offline-line'));
  screen.getByTestId('photos-scroll').props.refreshControl.props.onRefresh();
  expect(off.refresh).toHaveBeenCalled();
  await b.unmount();
  mockFeed.mockReturnValue(feed({ items: [], error: 'Not allowed' }));
  await render(<PhotosScreen />);
  expect(screen.getByText(/No photos in the last 30 days/)).toBeOnTheScreen();
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
});

test('caption: title, where, who and day, then the note', () => {
  expect(photoCaption(item('a', '2026-12-02') as never)).toMatch(/^Weeding · Okra Field · Ramesh · .+\nSoil dry$/);
  expect(photoCaption(item('b', '2026-12-02', { where: null, note: null }) as never)).not.toContain('\n');
  const taken = '2026-12-01T03:44:00Z'; // 9:14 AM in India
  expect(photoCaption(item('c', '2026-12-02', { takenAt: taken, note: null }) as never)).toMatch(/\nTaken 1 Dec(?: 2026)?, 9:14 AM(?: IST)?$/);
});

test('a photo that cannot be shown leaves no blank tile', async () => {
  await render(<PhotosScreen />);
  await fireEvent(screen.getByLabelText('Okra · 2 kg'), 'error');
  expect(screen.queryByText('Okra · 2 kg')).toBeNull();
  expect(screen.getAllByText('Okra Field')).toHaveLength(2);
});

test('draws a page of tiles at first and more when scrolled near the end', async () => {
  const many = Array.from({ length: PHOTO_PAGE + 4 }, (_, i) => item(`p${i}`, '2026-12-02', { title: `T${i}`, where: null }));
  mockFeed.mockReturnValue(feed({ items: many }));
  await render(<PhotosScreen />);
  expect(screen.getAllByText(/^T\d+$/)).toHaveLength(PHOTO_PAGE);
  const scroll = (y: number) => fireEvent.scroll(screen.getByTestId('photos-scroll'), { nativeEvent: { contentOffset: { y }, contentSize: { height: 3000, width: 300 }, layoutMeasurement: { height: 800, width: 300 } } });
  await scroll(100);
  expect(screen.getAllByText(/^T\d+$/)).toHaveLength(PHOTO_PAGE);
  await scroll(1700);
  expect(screen.getAllByText(/^T\d+$/)).toHaveLength(PHOTO_PAGE + 4);
});
