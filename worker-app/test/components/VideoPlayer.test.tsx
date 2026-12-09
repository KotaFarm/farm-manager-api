import { render, screen, userEvent } from '@testing-library/react-native';
import * as WebBrowser from 'expo-web-browser';
import { VideoPlayer } from '../../src/components/VideoPlayer';
import { VideoPlayer as WebVideoPlayer } from '../../src/components/VideoPlayer.web';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: jest.fn((u: string) => (u.startsWith('idb:gone') ? undefined : u)) }));

test('phones: a sent video plays in the in-app browser from its signed link', async () => {
  const uri = 'https://api/v1/photos?p=f1%2Fvideos%2Fv.mp4&e=1&s=x';
  await render(<VideoPlayer uri={uri} label="Video 1 of 1" />);
  await userEvent.press(screen.getByLabelText('Play video 1 of 1'));
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(uri);
});

test('phones: a video still waiting on the phone says it plays once sent', async () => {
  await render(<VideoPlayer uri="file:///docs/waiting-photos/c.mp4" label="Video" />);
  expect(screen.getByText('This video plays once it has been sent.')).toBeTruthy();
  expect(screen.queryByTestId('play-video')).toBeNull();
});

test("web: the browser's own player, also for a video still in the browser; nothing while it loads", async () => {
  const { toJSON } = await render(<WebVideoPlayer uri="idb:c.mp4" label="Video" />);
  expect(JSON.stringify(toJSON())).toContain('"type":"video"');
  expect(JSON.stringify(toJSON())).toContain('idb:c.mp4');
  const gone = await render(<WebVideoPlayer uri="idb:gone.mp4" label="Video" />);
  expect(JSON.stringify(gone.toJSON())).not.toContain('"type":"video"');
});
