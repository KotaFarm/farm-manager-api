import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import PhotosScreen, { PHOTO_PAGE } from '../../src/app/photos';
import { ApiError, api } from '../../src/lib/api';
import { saveAhead } from '../../src/lib/savedPhotos';
import { usePhotoFeed } from '../../src/lib/usePhotoFeed';
import { ownerFarm, ownerState } from '../mocks/owner';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/usePhotoFeed', () => ({ usePhotoFeed: jest.fn() }));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
jest.mock('../../src/lib/savedPhotos', () => ({ saveAhead: jest.fn(), savedUri: () => null, useSavedPhoto: (uri?: string) => ({ uri, failed: () => false }) }));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { photoAlbums: jest.fn(), photoSearch: jest.fn(), labelPhoto: jest.fn() } }));
jest.mock('../../src/lib/records/useRecords', () => ({
  useRecords: () => ({
    data: {
      crops: [{ id: '5', name: 'Okra', localName: 'भिंडी' }, { id: '6', name: 'Palak' }],
      zones: [{ id: '1', name: 'Shade net', localName: null }, { id: '2', name: 'Okra Field', localName: null }],
    },
  }),
}));
const mockFeed = usePhotoFeed as jest.Mock;
const { photoAlbums, photoSearch, labelPhoto } = api as unknown as Record<string, jest.Mock>;

const okra = { id: '5', name: 'Okra', localName: 'भिंडी' };
const net = { id: '1', name: 'Shade net', localName: null };
const item = (id: string, date: string, over = {}) => ({
  id, kind: 'work', url: `https://p/${id}.jpg`, caption: null, date, takenAt: null, by: 'Ramesh', title: 'Weeding', where: 'Okra Field', note: 'Soil dry', entryId: '1', ...over,
});
const labelled = (id: string, date: string, over = {}) => item(id, date, { crop: okra, cropBy: 'ai', places: [net], starred: false, ...over });
const feed = (over = {}) => ({
  items: [item('a', '2026-12-02'), item('b', '2026-12-02', { kind: 'harvest', where: null, title: 'Okra · 2 kg', note: null }), item('c', '2026-12-01')],
  from: '2026-11-03', error: null, offline: false, loadingOlder: false, refresh: jest.fn(), showOlder: jest.fn(), ...over,
});
const none = { crops: [], places: [], months: [], starred: { count: 0, covers: [] } };
const albums = {
  crops: [{ ...okra, count: 12, cover: 'https://p/okra.jpg' }, { id: '6', name: 'Palak', localName: null, count: 3, cover: null }, { id: '7', name: 'Radish', localName: 'मूली', count: 1, cover: null }],
  places: [{ ...net, count: 4, cover: null }],
  months: [{ month: '2026-10', count: 9 }],
  starred: { count: 2, covers: ['https://p/s1.jpg', 'https://p/s2.jpg'] },
};
const page = (items: unknown[], over = {}) => ({ items, total: items.length, nextCursor: null, ...over });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  photoAlbums.mockResolvedValue(none);
  photoSearch.mockResolvedValue(page([labelled('x', '2026-10-22'), labelled('y', '2026-10-02'), labelled('z', '2026-08-24', { starred: true })]));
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

test('newest photos by day; tap one for full screen with who, what and where; show older', async () => {
  const f = feed();
  mockFeed.mockReturnValue(f);
  await render(<PhotosScreen />);
  expect(screen.getAllByText('Okra Field')).toHaveLength(2);
  await userEvent.press(screen.getByLabelText('Okra · 2 kg, by Ramesh. Open'));
  expect(screen.getByText('2 / 3')).toBeOnTheScreen();
  expect(screen.getByText('Okra · 2 kg · by Ramesh')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Close photo'));
  expect(screen.queryByTestId('photo-viewer')).toBeNull();
  await userEvent.press(screen.getByTestId('show-older'));
  expect(f.showOlder).toHaveBeenCalled();
  expect(photoSearch).not.toHaveBeenCalled();
});

test('the search box finds photos of any age, by month', async () => {
  await render(<PhotosScreen />);
  await fireEvent.changeText(screen.getByLabelText(/^Search okra/), 'okra');
  expect(screen.getByText('Searching…')).toBeOnTheScreen();
  await waitFor(() => expect(screen.getByText('3 photos')).toBeOnTheScreen());
  expect(photoSearch).toHaveBeenLastCalledWith('gtok', 'f1', expect.objectContaining({ q: 'okra' }));
  expect(screen.getByText('Oct 2026')).toBeOnTheScreen();
  expect(screen.getByText('Aug 2026')).toBeOnTheScreen();
  expect(screen.getAllByText('Okra · Shade net')).toHaveLength(3);
  expect(screen.getAllByTestId('star-badge')).toHaveLength(1);
  expect(screen.queryByTestId('show-older')).toBeNull();
});

test('albums: a crop, then a place and month on top of it; tapping a filter clears it', async () => {
  photoAlbums.mockResolvedValue(albums);
  await render(<PhotosScreen />);
  await userEvent.press(await screen.findByLabelText('Okra, 12 photos'));
  await waitFor(() => expect(photoSearch).toHaveBeenLastCalledWith('gtok', 'f1', expect.objectContaining({ cropId: '5' })));
  expect(screen.getByText('Okra ✕')).toBeOnTheScreen();
  await userEvent.press(screen.getByText('Any month ▾'));
  await userEvent.press(screen.getByLabelText('Oct 2026'));
  expect(screen.getByText('Oct 2026 ✕')).toBeOnTheScreen();
  await userEvent.press(screen.getByText('Any place ▾'));
  await userEvent.press(screen.getByLabelText('Shade net'));
  await waitFor(() => expect(photoSearch).toHaveBeenLastCalledWith('gtok', 'f1', expect.objectContaining({ cropId: '5', month: '2026-10', zoneId: '1' })));
  await userEvent.press(screen.getByText('Okra ✕'));
  await userEvent.press(screen.getByText('Any crop ▾'));
  await userEvent.press(screen.getByText('Any crop ▾')); // closes the list again
  expect(screen.queryByLabelText('Palak')).toBeNull();
  await userEvent.press(screen.getByText('Any crop ▾'));
  await userEvent.press(screen.getByLabelText('Palak'));
  expect(screen.getByText('Palak ✕')).toBeOnTheScreen();
});

test('a place chip searches that place', async () => {
  photoAlbums.mockResolvedValue(albums);
  await render(<PhotosScreen />);
  await userEvent.press(await screen.findByLabelText('Shade net'));
  await waitFor(() => expect(photoSearch).toHaveBeenLastCalledWith('gtok', 'f1', expect.objectContaining({ zoneId: '1' })));
});

test('"To show" opens the starred photos, fetched onto the phone, and Show plays them', async () => {
  photoAlbums.mockResolvedValue(albums);
  photoSearch.mockResolvedValue(page([labelled('z', '2026-08-24', { starred: true })]));
  await render(<PhotosScreen />);
  await userEvent.press(await screen.findByLabelText('To show, 2 photos'));
  await waitFor(() => expect(screen.getByText('1 photo')).toBeOnTheScreen());
  expect(saveAhead).toHaveBeenCalledWith(['https://p/z.jpg']);
  await userEvent.press(screen.getByTestId('show-photos'));
  expect(screen.getByTestId('photo-viewer')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Close photo'));
  await userEvent.press(screen.getByText('To show ✕'));
  expect(screen.getByLabelText('To show, 2 photos')).toBeOnTheScreen();
});

test('no match, offline and refused searches say so', async () => {
  photoSearch.mockResolvedValueOnce(page([]));
  await render(<PhotosScreen />);
  const box = screen.getByLabelText(/^Search okra/);
  await fireEvent.changeText(box, 'zzz');
  expect(await screen.findByText(/No photos match/)).toBeOnTheScreen();
  photoSearch.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  await fireEvent.changeText(box, 'palak');
  expect(await screen.findByText('Shows when there is signal.')).toBeOnTheScreen();
  await userEvent.press(screen.getByTestId('offline-line'));
  expect(await screen.findByText('3 photos')).toBeOnTheScreen();
  await act(async () => screen.getByTestId('photos-scroll').props.refreshControl.props.onRefresh());
  photoSearch.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  await fireEvent.changeText(box, 'corn');
  expect(await screen.findByText('Not allowed')).toBeOnTheScreen();
});

test('labels on the open photo: tap one for more like it', async () => {
  mockFeed.mockReturnValue(feed({ items: [labelled('a', '2026-12-02', { takenAt: '2026-12-01T03:44:00Z' })] }));
  await render(<PhotosScreen />);
  const openIt = () => userEvent.press(screen.getByLabelText('Okra · Shade net, by Ramesh. Open'));
  await openIt();
  expect(screen.getByText('भिंडी · Okra')).toBeOnTheScreen();
  expect(screen.getByText(/^Weeding · by Ramesh\s+Taken 1 Dec(?: 2026)?, 9:14 AM/)).toBeOnTheScreen();
  expect(screen.getByText('Soil dry')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('More photos of Okra'));
  expect(screen.queryByTestId('photo-viewer')).toBeNull();
  expect(await screen.findByText('Okra ✕')).toBeOnTheScreen();
  await userEvent.press(screen.getByText('Okra ✕'));
  await openIt();
  await userEvent.press(screen.getByLabelText('More photos of Shade net'));
  expect(await screen.findByText('Shade net ✕')).toBeOnTheScreen();
  await userEvent.press(screen.getByText('Shade net ✕'));
  await openIt();
  await userEvent.press(screen.getByLabelText('More photos of this month'));
  expect(await screen.findByText('Dec 2026 ✕')).toBeOnTheScreen();
});

test('a place known only from the photos found keeps a stand-in name until its photos are in', async () => {
  const shed = { id: '9', name: 'Shed', localName: null };
  photoSearch.mockResolvedValueOnce(page([labelled('s', '2026-10-02', { crop: null, places: [shed] })]));
  await render(<PhotosScreen />);
  await fireEvent.changeText(screen.getByLabelText(/^Search okra/), 'shed');
  await userEvent.press(await screen.findByLabelText('Shed, by Ramesh. Open'));
  photoSearch.mockReturnValueOnce(new Promise(() => undefined));
  await userEvent.press(screen.getByLabelText('More photos of Shed'));
  expect(screen.getByText('Chosen ✕')).toBeOnTheScreen();
});

test('a star shows at once and is saved; no signal takes it back and says so', async () => {
  mockFeed.mockReturnValue(feed({ items: [labelled('a', '2026-12-02')] }));
  labelPhoto.mockResolvedValueOnce({ id: 'a', crop: okra, cropBy: 'ai', places: [net], starred: true });
  await render(<PhotosScreen />);
  await userEvent.press(screen.getByLabelText('Okra · Shade net, by Ramesh. Open'));
  await userEvent.press(screen.getByLabelText('Add to To show'));
  expect(labelPhoto).toHaveBeenCalledWith('gtok', 'f1', 'a', { starred: true });
  expect(photoAlbums).toHaveBeenCalledTimes(2);
  labelPhoto.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  await userEvent.press(screen.getByLabelText('Remove from To show'));
  expect(await screen.findByText(/No signal: not saved/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Remove from To show')).toBeOnTheScreen();
});

test('Fix label: pick the crop and place, no typing; nothing changed sends nothing', async () => {
  mockFeed.mockReturnValue(feed({ items: [labelled('a', '2026-12-02')] }));
  await render(<PhotosScreen />);
  await userEvent.press(screen.getByLabelText('Okra · Shade net, by Ramesh. Open'));
  const fix = () => userEvent.press(screen.getByLabelText('Fix label'));
  await fix();
  expect(screen.getByText('What is in this photo?')).toBeOnTheScreen();
  expect(screen.getByText('Suggested by AI: Okra')).toBeOnTheScreen();
  await userEvent.press(screen.getByTestId('save-label'));
  expect(labelPhoto).not.toHaveBeenCalled();
  await fix();
  await userEvent.press(screen.getByLabelText('Close form'));

  let answer: (v: unknown) => void = () => undefined;
  labelPhoto.mockReturnValueOnce(new Promise((r) => (answer = r)));
  await fix();
  await userEvent.press(screen.getByLabelText('Palak'));
  await userEvent.press(screen.getByLabelText('Okra Field'));
  await userEvent.press(screen.getByTestId('save-label'));
  expect(labelPhoto).toHaveBeenCalledWith('gtok', 'f1', 'a', { cropId: '6', zoneId: '2' });
  expect(screen.getByLabelText('More photos of Palak')).toBeOnTheScreen(); // before the server answers
  expect(screen.getByLabelText('More photos of Okra Field')).toBeOnTheScreen();
  await act(async () => answer({ id: 'a', crop: { id: '6', name: 'Palak', localName: null }, cropBy: 'person', places: [{ id: '2', name: 'Okra Field', localName: null }], starred: false }));

  labelPhoto.mockRejectedValueOnce(new ApiError('Photo not found', 404));
  await fix();
  await userEvent.press(screen.getByLabelText('Palak'));
  await userEvent.press(screen.getByLabelText('Okra Field'));
  await userEvent.press(screen.getByTestId('save-label'));
  expect(labelPhoto).toHaveBeenLastCalledWith('gtok', 'f1', 'a', { cropId: null, zoneId: null });
  expect(await screen.findByText('Photo not found')).toBeOnTheScreen();
  expect(screen.getByLabelText('More photos of Palak')).toBeOnTheScreen();
});

test('a photo with no labels can get one; a failed first fix goes back to none', async () => {
  mockFeed.mockReturnValue(feed({ items: [item('a', '2026-12-02')] }));
  labelPhoto.mockRejectedValueOnce(new ApiError('Nope', 400));
  await render(<PhotosScreen />);
  await userEvent.press(screen.getByLabelText('Okra Field, by Ramesh. Open'));
  expect(screen.getByText('Weeding · Okra Field · by Ramesh')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Fix label'));
  await userEvent.press(screen.getByLabelText('Okra'));
  await userEvent.press(screen.getByTestId('save-label'));
  expect(await screen.findByText('Nope')).toBeOnTheScreen();
  expect(screen.queryByLabelText('More photos of Okra')).toBeNull();
});

test('fixing only the place leaves the crop alone', async () => {
  mockFeed.mockReturnValue(feed({ items: [labelled('a', '2026-12-02')] }));
  labelPhoto.mockReturnValueOnce(new Promise(() => undefined));
  await render(<PhotosScreen />);
  await userEvent.press(screen.getByLabelText('Okra · Shade net, by Ramesh. Open'));
  await userEvent.press(screen.getByLabelText('Fix label'));
  await userEvent.press(screen.getByLabelText('Okra Field'));
  await userEvent.press(screen.getByTestId('save-label'));
  expect(labelPhoto).toHaveBeenCalledWith('gtok', 'f1', 'a', { zoneId: '2' });
  expect(screen.getByLabelText('More photos of Okra')).toBeOnTheScreen();
});

test('a Viewer sees labels but can neither star nor fix', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer', permissions: ['field:read'] };
  mockFeed.mockReturnValue(feed({ items: [labelled('a', '2026-12-02')] }));
  await render(<PhotosScreen />);
  await userEvent.press(screen.getByLabelText('Okra · Shade net, by Ramesh. Open'));
  expect(screen.getByLabelText('More photos of Okra')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Fix label')).toBeNull();
  expect(screen.queryByLabelText('Add to To show')).toBeNull();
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

test('scrolling past the found photos loads the next page; the viewer asks for it too', async () => {
  const many = Array.from({ length: PHOTO_PAGE }, (_, i) => labelled(`m${i}`, '2026-10-02'));
  photoSearch.mockResolvedValueOnce(page(many, { total: 40, nextCursor: 'c1' })).mockResolvedValueOnce(page([labelled('n1', '2026-09-02')], { total: null }));
  await render(<PhotosScreen />);
  await fireEvent.changeText(screen.getByLabelText(/^Search okra/), 'okra');
  expect(await screen.findByText('40 photos')).toBeOnTheScreen();
  await waitFor(() => expect(photoSearch).toHaveBeenLastCalledWith('gtok', 'f1', expect.objectContaining({ q: 'okra', cursor: 'c1' })));
  await userEvent.press(screen.getByTestId('show-photos'));
  expect(await screen.findByText(`1 / ${PHOTO_PAGE + 1}`)).toBeOnTheScreen();
});
