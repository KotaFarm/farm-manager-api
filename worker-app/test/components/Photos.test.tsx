import { act, fireEvent, render, renderHook, screen, userEvent } from '@testing-library/react-native';
import { Dimensions, FlatList } from 'react-native';
import { PhotoImage, PhotoStrip, PhotoViewer, SHOW_MS, prefetchFull, sizedUri, useBrokenPhotos } from '../../src/components/Photos';
import { useShownUri } from '../../src/lib/photoFiles';
import { saveAhead, savedUri, useSavedPhoto } from '../../src/lib/savedPhotos';

jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: jest.fn((u: string) => (u.startsWith('idb:gone') ? undefined : u)) }));

jest.mock('../../src/lib/savedPhotos', () => ({
  saveAhead: jest.fn(),
  savedUri: jest.fn(() => null),
  useSavedPhoto: jest.fn((uri?: string) => ({ uri, failed: () => false })),
}));

const ahead = saveAhead as jest.Mock;
const asked = () => ahead.mock.calls.flatMap(([urls]) => urls as string[]);
/** Slide the viewer to a photo (0 is the first), as a finger or the arrows do. */
const slideTo = (n: number) => {
  const { width } = Dimensions.get('window');
  return fireEvent.scroll(screen.getByTestId('photo-pages'), { nativeEvent: { contentOffset: { x: n * width, y: 0 }, contentSize: { width: 9 * width, height: 600 }, layoutMeasurement: { width, height: 600 } } });
};

beforeEach(() => ahead.mockClear());

test('nothing to show: no strip', async () => {
  await render(<PhotoStrip uris={[]} />);
  expect(screen.queryByLabelText(/open/)).toBeNull();
});

test('tap a photo to see it full screen, move between photos, and close', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://p/2.jpg', 'idb:gone']} label="Harvest photo" size={56} />);
  await userEvent.press(screen.getByLabelText('Harvest photo 2 of 3, open'));
  expect(screen.getByTestId('photo-viewer')).toBeTruthy();
  expect(screen.getByText('2 / 3')).toBeTruthy();
  await slideTo(2);
  expect(screen.getByText('3 / 3')).toBeTruthy();
  // Pulled past the end: stays on the last one.
  await slideTo(3);
  expect(screen.getByText('3 / 3')).toBeTruthy();
  await slideTo(0);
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

test('a photo that fails to load drops out instead of leaving a blank tile', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://drive/view']} label="Harvest photo" />);
  const second = screen.getAllByLabelText('Harvest photo')[1];
  await fireEvent(second, 'error');
  await fireEvent(screen.getByLabelText('Harvest photo'), 'error');
  expect(screen.queryByLabelText(/Harvest photo/)).toBeNull();
});

test('only one bad photo of two: the other stays', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://drive/view']} label="Harvest photo" />);
  await fireEvent(screen.getAllByLabelText('Harvest photo')[1], 'error');
  expect(screen.getByLabelText('Harvest photo 1 of 1, open')).toBeOnTheScreen();
});

test('the same broken photo reported twice changes nothing', async () => {
  const { result } = await renderHook(() => useBrokenPhotos());
  await act(() => result.current[1]('a'));
  const first = result.current[0];
  await act(() => result.current[1]('a'));
  expect(result.current[0]).toBe(first);
  expect([...first]).toEqual(['a']);
});

describe('smaller copies', () => {
  const link = 'https://api/v1/photos?p=f%2Fa.jpg&e=1765000000&s=abc';

  test('signed photo links ask for a size; other addresses are left alone', () => {
    expect(sizedUri(link, 'tile')).toBe(`${link}&w=400`);
    expect(sizedUri(link, 'full')).toBe(`${link}&w=1280`);
    expect(sizedUri(`${link}&w=400`, 'full')).toBe(`${link}&w=400`);
    expect(sizedUri('file:///waiting-photos/x.jpg', 'tile')).toBe('file:///waiting-photos/x.jpg');
    expect(sizedUri('https://drive.google.com/view?id=1', 'tile')).toBe('https://drive.google.com/view?id=1');
  });

  test('tiles load the small copy, full screen the large one, and the photos around it are fetched ahead, next ones first', async () => {
    const uris = Array.from({ length: 20 }, (_, n) => `${link}${n}`);
    const full = (n: number) => `${uris[n]}&w=1280`;
    await render(<PhotoStrip uris={uris} label="Farm photo" />);
    expect(screen.getAllByLabelText('Farm photo')[0].props.source).toEqual({ uri: `${uris[0]}&w=400` });
    await userEvent.press(screen.getByLabelText('Farm photo 6 of 20, open'));
    // Finger-down already started the tapped photo's sharp copy.
    expect(ahead.mock.calls[0]).toEqual([[full(5)]]);
    expect(ahead).toHaveBeenLastCalledWith([5, 6, 7, 8, 9, 10, 11, 12, 13, 4, 3, 2].map(full));
    expect(screen.getByLabelText('Photo 6 of 20').props.source).toEqual({ uri: full(5) });
    // Pages have a real size: with "100%" of a sideways list they were all black.
    const { width, height } = Dimensions.get('window');
    expect(screen.getByLabelText('Photo 6 of 20').parent).toHaveStyle({ width, height: Math.round(height * 0.8) });
    await slideTo(6);
    expect(asked()).toContain(full(14));
  });

  test('the viewer shows the tile at once, softened, until the sharp copy has loaded', async () => {
    const uris = [`${link}1`, `${link}2`];
    await render(<PhotoViewer uris={uris} start={0} onClose={() => undefined} />);
    const tile = screen.getAllByLabelText('Loading photo')[0];
    expect(tile.props.source).toEqual({ uri: `${uris[0]}&w=400` });
    expect(tile.props.blurRadius).toBe(2);
    const waiting = screen.getAllByLabelText('Loading the sharp photo').length;
    await act(() => fireEvent(screen.getByLabelText('Photo 1 of 2'), 'load'));
    expect(screen.queryAllByLabelText('Loading the sharp photo')).toHaveLength(waiting - 1);
  });

  test('a photo already on the phone opens sharp, with no spinner', async () => {
    (savedUri as jest.Mock).mockReturnValue('file:///cache/farm-photos/a');
    await render(<PhotoViewer uris={[link]} start={0} onClose={() => undefined} />);
    expect(screen.getByLabelText('Photo 1 of 1')).toBeTruthy();
    expect(screen.queryByLabelText('Loading the sharp photo')).toBeNull();
    (savedUri as jest.Mock).mockReturnValue(null);
  });

  test('the arrows slide the pages; a new window width keeps the photo being looked at', async () => {
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
    const old = Dimensions.get('window');
    const { width } = old;
    await render(<PhotoViewer uris={['https://p/1.jpg', 'https://p/2.jpg', 'https://p/3.jpg']} start={1} onClose={() => undefined} />);
    await userEvent.press(screen.getByLabelText('Next photo'));
    expect(scroll).toHaveBeenLastCalledWith({ offset: 2 * width, animated: true });
    await userEvent.press(screen.getByLabelText('Previous photo'));
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: true });
    await slideTo(2);
    await act(() => Dimensions.set({ window: { ...old, width: width + 100 } }));
    expect(screen.getByText('3 / 3')).toBeTruthy();
    expect(screen.getByLabelText('Photo 3 of 3')).toBeTruthy();
    await act(() => Dimensions.set({ window: old }));
    scroll.mockRestore();
  });

  test('a photo still being fetched holds its place; a bad copy on the phone is not reported as broken', async () => {
    const bad = jest.fn();
    const failed = jest.fn(() => true);
    const saved = useSavedPhoto as jest.Mock;
    saved.mockReturnValue({ uri: undefined, failed });
    const { rerender } = await render(<PhotoImage uri={link} label="Farm photo" style={{}} onError={bad} />);
    expect(screen.getByLabelText('Farm photo').props.source).toBeUndefined();
    await rerender(<PhotoImage uri={link} label="Farm photo" style={{}} contain onError={bad} />);
    expect(screen.getByLabelText('Farm photo').props.source).toBeUndefined();
    saved.mockReturnValue({ uri: 'file:///a', failed });
    await rerender(<PhotoImage uri={link} label="Farm photo" style={{}} onError={bad} />);
    await fireEvent(screen.getByLabelText('Farm photo'), 'error');
    expect(bad).not.toHaveBeenCalled();
    failed.mockReturnValue(false);
    await fireEvent(screen.getByLabelText('Farm photo'), 'error');
    expect(bad).toHaveBeenCalled();
    await rerender(<PhotoImage uri={link} label="Farm photo" style={{}} />);
    await fireEvent(screen.getByLabelText('Farm photo'), 'error'); // nobody to tell: fine
    saved.mockImplementation((uri?: string) => ({ uri, failed: () => false }));
  });

  test('fetching ahead skips videos and voice notes', () => {
    prefetchFull('https://api/v1/photos?p=f%2Fvideos%2Fv.mp4&e=1&s=x', 'https://api/v1/photos?p=f%2Fvideos%2Fa.m4a&e=1&s=x', link);
    expect(asked()).toEqual([`${link}&w=1280`]);
  });
});

test('a video shows as a ▶ tile (never downloaded for a tile) and plays in the viewer', async () => {
  const video = 'https://api/v1/photos?p=f1%2Fvideos%2F2026-12%2Fv.mp4&e=1&s=x';
  await render(<PhotoStrip uris={[video, 'https://p/1.jpg']} label="Work photo" />);
  expect(screen.getByLabelText('Work photo, video')).toBeTruthy();
  await userEvent.press(screen.getByLabelText('Work photo 1 of 2, open'));
  expect(asked().join()).not.toContain('videos');
  expect(screen.getByTestId('video-player')).toBeTruthy();
  // Slid on: the player is gone, so it doesn't play on unseen.
  await slideTo(1);
  expect(screen.queryByTestId('video-player')).toBeNull();
});

test('voice notes on an entry show as players above its photos; a voice note alone too', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://api/v1/photos?p=f1%2Fvideos%2Fa.m4a&e=1&s=x']} label="Work photo" />);
  expect(screen.getAllByTestId('voice-note')).toHaveLength(1);
  expect(screen.getByLabelText('Work photo 1 of 1, open')).toBeTruthy();
  await render(<PhotoStrip uris={['idb:b.weba']} />);
  expect(screen.queryByLabelText(/open/)).toBeNull();
  expect(screen.getAllByTestId('voice-note').length).toBeGreaterThan(0);
});

describe('showing photos to someone', () => {
  const uris = Array.from({ length: 12 }, (_, n) => `https://p/${n}.jpg`);
  let scroll: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    scroll.mockRestore();
  });

  test('"Show" moves on by itself, stops at the last photo, and asks for more near the end', async () => {
    const more = jest.fn();
    const { width } = Dimensions.get('window');
    await render(<PhotoViewer uris={uris} start={0} onClose={() => undefined} play onNearEnd={more} />);
    expect(more).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(SHOW_MS));
    expect(scroll).toHaveBeenCalledWith({ offset: width, animated: true });
    await slideTo(11);
    expect(more).toHaveBeenCalled();
    scroll.mockClear();
    await act(() => jest.advanceTimersByTime(SHOW_MS * 2));
    expect(scroll).not.toHaveBeenCalled();
  });

  test('a finger or an arrow takes over', async () => {
    const a = await render(<PhotoViewer uris={uris} start={0} onClose={() => undefined} play />);
    await fireEvent(screen.getByTestId('photo-pages'), 'scrollBeginDrag');
    await act(() => jest.advanceTimersByTime(SHOW_MS * 2));
    expect(scroll).not.toHaveBeenCalled();
    await a.unmount();
    await render(<PhotoViewer uris={uris} start={0} onClose={() => undefined} play />);
    await fireEvent.press(screen.getByLabelText('Next photo'));
    expect(scroll).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTime(SHOW_MS * 2));
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});

test('a list that gets shorter while open stays on a photo; captions still show', async () => {
  const { rerender } = await render(<PhotoViewer uris={['https://p/1.jpg', 'https://p/2.jpg']} captions={['one', 'two']} start={1} onClose={() => undefined} />);
  expect(screen.getByText('two')).toBeOnTheScreen();
  await rerender(<PhotoViewer uris={['https://p/1.jpg']} captions={['one']} start={1} onClose={() => undefined} />);
  expect(screen.getByText('one')).toBeOnTheScreen();
});
