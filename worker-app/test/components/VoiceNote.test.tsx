import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { VoiceNoteAdd } from '../../src/components/VoiceNote';
import { VoicePlayer, clock } from '../../src/components/VoicePlayer';
import { Screen } from '../../src/components/ui';
import { keepVoice } from '../../src/lib/device';
import { setCurrentLang } from '../../src/lib/lang';
import { forgetPhoto } from '../../src/lib/photoFiles';
import type { PendingPhoto } from '../../src/lib/outbox';
import { player, playerStatus, recorder, recorderState, requestRecordingPermissionsAsync, setAudioModeAsync } from '../mocks/expo-audio';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/device', () => ({
  VOICE_MAX_SECONDS: 30,
  keepVoice: jest.fn(async (uri: string, type?: string) => ({ uri: `kept:${uri}`, mimeType: type ?? 'audio/mp4' })),
}));
jest.mock('../../src/lib/photoFiles', () => ({
  forgetPhoto: jest.fn(async () => undefined),
  useShownUri: jest.fn((u: string) => (u.startsWith('idb:gone') ? undefined : u)),
}));

const mockKeep = keepVoice as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  setCurrentLang('en');
  recorder.uri = 'file:///cache/rec.m4a';
  Object.assign(recorderState, { isRecording: false, durationMillis: 0 });
  Object.assign(playerStatus, { playing: false, currentTime: 0, duration: 0, didJustFinish: false });
});

function Harness(props: { start?: PendingPhoto | null; onChange?: (n: PendingPhoto | null) => void }) {
  return (
    <Screen>
      <VoiceNoteAdd note={props.start ?? null} onChange={props.onChange ?? jest.fn()} />
    </Screen>
  );
}

test('"0:09"', () => {
  expect(clock(9400)).toBe('0:09');
  expect(clock(75000)).toBe('1:15');
  expect(clock(-5)).toBe('0:00');
});

test('tap to record, see the time, tap ■ to stop: the note is kept on the phone', async () => {
  const onChange = jest.fn();
  recorderState.durationMillis = 9000;
  await render(<Harness onChange={onChange} />);
  await userEvent.press(screen.getByLabelText('Speak a note'));
  expect(setAudioModeAsync).toHaveBeenCalledWith({ allowsRecording: true, playsInSilentMode: true });
  expect(recorder.record).toHaveBeenCalled();
  expect(screen.getByTestId('voice-recording')).toHaveTextContent(/0:09 \/ 0:30/);
  await userEvent.press(screen.getByLabelText('Stop recording'));
  expect(recorder.stop).toHaveBeenCalled();
  expect(mockKeep).toHaveBeenCalledWith('file:///cache/rec.m4a', undefined);
  expect(onChange).toHaveBeenCalledWith({ uri: 'kept:file:///cache/rec.m4a', mimeType: 'audio/mp4' });
});

test('stops by itself at 30 seconds, once', async () => {
  jest.useFakeTimers();
  const onChange = jest.fn();
  await render(<Harness onChange={onChange} />);
  await act(async () => {
    fireEvent.press(screen.getByTestId('voice-record'));
  });
  expect(recorder.record).toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(30_000);
  });
  expect(recorder.stop).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

test('a second tap on ■ while it is stopping does nothing more', async () => {
  let finish = () => undefined as void;
  recorder.stop.mockImplementationOnce(() => new Promise<undefined>((r) => (finish = () => r(undefined))));
  const onChange = jest.fn();
  await render(<Harness onChange={onChange} />);
  await userEvent.press(screen.getByTestId('voice-record'));
  await act(async () => {
    fireEvent.press(screen.getByTestId('voice-stop'));
  });
  await act(async () => {
    fireEvent.press(screen.getByTestId('voice-stop'));
  });
  await act(async () => finish());
  expect(recorder.stop).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('on the web the browser says the format', async () => {
  const os = Platform.OS;
  Platform.OS = 'web';
  const fetchMock = jest.fn(async () => ({ blob: async () => ({ type: 'audio/webm;codecs=opus' }) }));
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
  recorder.uri = 'blob:rec';
  await render(<Harness />);
  await userEvent.press(screen.getByTestId('voice-record'));
  await userEvent.press(screen.getByTestId('voice-stop'));
  expect(mockKeep).toHaveBeenCalledWith('blob:rec', 'audio/webm;codecs=opus');
  Platform.OS = os;
});

test('no recording made: nothing added; a failed save says so', async () => {
  const onChange = jest.fn();
  recorder.uri = null;
  await render(<Harness onChange={onChange} />);
  await userEvent.press(screen.getByTestId('voice-record'));
  await userEvent.press(screen.getByTestId('voice-stop'));
  expect(onChange).not.toHaveBeenCalled();
  recorder.uri = 'file:///r.m4a';
  recorder.stop.mockRejectedValueOnce(new Error('disk'));
  await userEvent.press(screen.getByTestId('voice-record'));
  await userEvent.press(screen.getByTestId('voice-stop'));
  expect(screen.getByText('Could not save the recording. Try again.')).toBeOnTheScreen();
});

test('microphone refused, or the recorder fails to start: says so', async () => {
  requestRecordingPermissionsAsync.mockResolvedValueOnce({ granted: false });
  await render(<Harness />);
  await userEvent.press(screen.getByTestId('voice-record'));
  expect(screen.getByText('The microphone is off for this app. Allow it in the phone settings.')).toBeOnTheScreen();
  expect(recorder.record).not.toHaveBeenCalled();
  recorder.prepareToRecordAsync.mockRejectedValueOnce(new Error('busy'));
  await userEvent.press(screen.getByTestId('voice-record'));
  expect(screen.getByText('Could not start recording. Try again.')).toBeOnTheScreen();
});

test('a recorded note can be played and deleted (the phone copy is forgotten)', async () => {
  const onChange = jest.fn();
  await render(<Harness start={{ uri: 'file:///v.m4a', mimeType: 'audio/mp4' }} onChange={onChange} />);
  expect(screen.getByTestId('voice-note')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Delete voice note'));
  expect(onChange).toHaveBeenCalledWith(null);
  expect(forgetPhoto).toHaveBeenCalledWith('file:///v.m4a');
});

test('player: plays, pauses, starts again from the top once finished, shows its length; Hindi on worker screens', async () => {
  setCurrentLang('both');
  playerStatus.duration = 14;
  const { rerender } = await render(<Screen><VoicePlayer uri="https://api/v1/photos?p=f1%2Fvideos%2Fa.m4a&e=1&s=x" /></Screen>);
  expect(screen.getByText(/0:00 \/ 0:14/)).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Play voice note · आवाज़ नोट सुनें'));
  expect(setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentMode: true });
  expect(player.seekTo).not.toHaveBeenCalled();
  expect(player.play).toHaveBeenCalled();
  playerStatus.playing = true;
  await rerender(<Screen><VoicePlayer uri="https://x/b.m4a" /></Screen>);
  await userEvent.press(screen.getByLabelText('Pause voice note · आवाज़ नोट रोकें'));
  expect(player.pause).toHaveBeenCalled();
  Object.assign(playerStatus, { playing: false, currentTime: 14 });
  await rerender(<Screen><VoicePlayer uri="https://x/c.m4a" /></Screen>);
  await userEvent.press(screen.getByLabelText('Play voice note · आवाज़ नोट सुनें'));
  expect(player.seekTo).toHaveBeenCalledWith(0);
  player.seekTo.mockClear();
  Object.assign(playerStatus, { currentTime: 3, duration: Infinity, didJustFinish: true });
  await rerender(<Screen><VoicePlayer uri="https://x/d.m4a" /></Screen>);
  expect(screen.queryByText(/ \/ /)).toBeNull();
  await userEvent.press(screen.getByLabelText('Play voice note · आवाज़ नोट सुनें'));
  expect(player.seekTo).toHaveBeenCalledWith(0);
});

test('player on owner screens is English only; a note the phone no longer has cannot play', async () => {
  setCurrentLang('both');
  await render(<Screen mode="owner"><VoicePlayer uri="idb:gone.weba" /></Screen>);
  expect(screen.getByText(/^Voice note · 0:00/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Play voice note')).toBeDisabled();
});
