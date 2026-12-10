/** expo-audio for tests: a recorder and a player whose answers tests set. */
export const recorder = {
  prepareToRecordAsync: jest.fn(async () => undefined),
  record: jest.fn(),
  stop: jest.fn(async () => undefined),
  uri: 'file:///cache/rec.m4a' as string | null,
};
export const recorderState = { isRecording: false, durationMillis: 0 };
export const player = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => undefined) };
export const playerStatus = { playing: false, currentTime: 0, duration: 0, didJustFinish: false };
export const useAudioRecorder = jest.fn(() => recorder);
export const useAudioRecorderState = jest.fn(() => ({ ...recorderState }));
export const useAudioPlayer = jest.fn((_source?: unknown) => player);
export const useAudioPlayerStatus = jest.fn(() => ({ ...playerStatus }));
export const requestRecordingPermissionsAsync = jest.fn(async () => ({ granted: true }));
export const setAudioModeAsync = jest.fn(async (_mode?: unknown) => undefined);
export const AudioQuality = { MIN: 0, LOW: 32, MEDIUM: 64, HIGH: 96, MAX: 127 };
export const IOSOutputFormat = { MPEG4AAC: 'aac ' };
