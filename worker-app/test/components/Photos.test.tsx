import { act, fireEvent, render, renderHook, screen, userEvent } from '@testing-library/react-native';
import { Image } from 'react-native';
import { PhotoStrip, PhotoViewer, prefetchFull, sizedUri, useBrokenPhotos } from '../../src/components/Photos';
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

  test('tiles load the small copy, full screen the large one, and the photos either side are fetched ahead', async () => {
    const prefetch = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
    const uris = [`${link}1`, `${link}2`, `${link}3`];
    await render(<PhotoStrip uris={uris} label="Farm photo" />);
    expect(screen.getAllByLabelText('Farm photo')[0].props.source).toEqual({ uri: `${uris[0]}&w=400` });
    await userEvent.press(screen.getByLabelText('Farm photo 2 of 3, open'));
    // Finger-down already started the tapped photo's sharp copy.
    expect(prefetch).toHaveBeenCalledWith(`${uris[1]}&w=1280`);
    expect(screen.getByLabelText('Photo 2 of 3').props.source).toEqual({ uri: `${uris[1]}&w=1280` });
    expect(prefetch).toHaveBeenCalledWith(`${uris[0]}&w=1280`);
    expect(prefetch).toHaveBeenCalledWith(`${uris[2]}&w=1280`);
    prefetch.mockRejectedValue(new Error('offline'));
    await userEvent.press(screen.getByLabelText('Next photo'));
    expect(screen.getByText('3 / 3')).toBeTruthy();
  });

  test('the viewer shows the tile at once, softened, until the sharp copy has loaded', async () => {
    jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
    const uris = [`${link}1`, `${link}2`];
    await render(<PhotoViewer uris={uris} start={0} onClose={() => undefined} />);
    const tile = screen.getByLabelText('Loading photo');
    expect(tile.props.source).toEqual({ uri: `${uris[0]}&w=400` });
    expect(tile.props.blurRadius).toBe(2);
    expect(screen.getByLabelText('Loading the sharp photo')).toBeTruthy();
    await act(() => fireEvent(screen.getByLabelText('Photo 1 of 2'), 'load'));
    expect(screen.queryByLabelText('Loading photo')).toBeNull();
    expect(screen.queryByLabelText('Loading the sharp photo')).toBeNull();
    // The next photo starts soft again.
    await userEvent.press(screen.getByLabelText('Next photo'));
    expect(screen.getByLabelText('Loading photo').props.source).toEqual({ uri: `${uris[1]}&w=400` });
  });

  test('prefetching skips photos that are not on the server', () => {
    const prefetch = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
    prefetch.mockClear();
    prefetchFull('file:///waiting-photos/x.jpg');
    expect(prefetch).not.toHaveBeenCalled();
  });
});

test('a video shows as a ▶ tile (never downloaded for a tile) and plays in the viewer', async () => {
  const prefetch = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  const video = 'https://api/v1/photos?p=f1%2Fvideos%2F2026-12%2Fv.mp4&e=1&s=x';
  await render(<PhotoStrip uris={[video, 'https://p/1.jpg']} label="Work photo" />);
  expect(screen.getByLabelText('Work photo, video')).toBeTruthy();
  await userEvent.press(screen.getByLabelText('Work photo 1 of 2, open'));
  expect(prefetch).not.toHaveBeenCalledWith(expect.stringContaining('videos'));
  expect(screen.getByTestId('video-player')).toBeTruthy();
  expect(screen.queryByLabelText('Loading the sharp photo')).toBeNull();
  await userEvent.press(screen.getByLabelText('Next photo'));
  expect(screen.queryByTestId('video-player')).toBeNull();
  prefetch.mockRestore();
});

test('voice notes on an entry show as players above its photos; a voice note alone too', async () => {
  await render(<PhotoStrip uris={['https://p/1.jpg', 'https://api/v1/photos?p=f1%2Fvideos%2Fa.m4a&e=1&s=x']} label="Work photo" />);
  expect(screen.getAllByTestId('voice-note')).toHaveLength(1);
  expect(screen.getByLabelText('Work photo 1 of 1, open')).toBeTruthy();
  await render(<PhotoStrip uris={['idb:b.weba']} />);
  expect(screen.queryByLabelText(/open/)).toBeNull();
  expect(screen.getAllByTestId('voice-note').length).toBeGreaterThan(0);
});
