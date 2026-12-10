import { act, renderHook } from '@testing-library/react-native';
import * as Speech from 'expo-speech';
import { setCurrentLang } from '../../src/lib/lang';
import { HINDI, SCREEN_HELP, SPEAK_RATE, VOICES_WAIT_MS, hasHindiVoice, resetSpeech, say, saySaved, stopSpeaking, useCanSpeak } from '../../src/lib/speak';
import { voices } from '../mocks/expo-speech';

const speech = Speech as jest.Mocked<typeof Speech>;

beforeEach(() => {
  resetSpeech();
  jest.clearAllMocks();
  voices.splice(0, voices.length, { language: 'hi-IN' });
  setCurrentLang('both');
});

test('a phone with a Hindi voice can speak (asked once); one without, or that fails to answer, cannot', async () => {
  expect(await hasHindiVoice()).toBe(true);
  expect(await hasHindiVoice()).toBe(true);
  expect(speech.getAvailableVoicesAsync).toHaveBeenCalledTimes(1);
  resetSpeech();
  voices.splice(0, voices.length, { language: 'en-US' }, { language: 'hin' });
  expect(await hasHindiVoice()).toBe(false);
  resetSpeech();
  speech.getAvailableVoicesAsync.mockRejectedValueOnce(new Error('no tts'));
  expect(await hasHindiVoice()).toBe(false);
});

test('a browser that never lists its voices gives up after a moment', async () => {
  jest.useFakeTimers();
  speech.getAvailableVoicesAsync.mockReturnValueOnce(new Promise(() => undefined));
  const asked = hasHindiVoice();
  jest.advanceTimersByTime(VOICES_WAIT_MS);
  expect(await asked).toBe(false);
  jest.useRealTimers();
});

test('useCanSpeak: yes with a Hindi voice, not when the phone is set to English', async () => {
  const { result, unmount } = await renderHook(() => useCanSpeak());
  await act(async () => undefined);
  expect(result.current).toBe(true);
  setCurrentLang('en');
  const english = await renderHook(() => useCanSpeak());
  await act(async () => undefined);
  expect(english.result.current).toBe(false);
  await unmount();
  // Unmounted before the answer: nothing is set.
  resetSpeech();
  let answer = (_v: { language: string }[]) => undefined as void;
  speech.getAvailableVoicesAsync.mockReturnValueOnce(new Promise((r) => (answer = r as typeof answer)) as never);
  const early = await renderHook(() => useCanSpeak());
  await early.unmount();
  await act(async () => answer([{ language: 'hi-IN' }]));
  expect(early.result.current).toBe(false);
});

test('say cuts off what was being said and speaks Hindi a little slower; stop stops', () => {
  const done = jest.fn();
  say('नमस्ते', done);
  expect(speech.stop).toHaveBeenCalled();
  expect(speech.speak).toHaveBeenCalledWith('नमस्ते', { language: HINDI, rate: SPEAK_RATE, onDone: done, onStopped: done, onError: done });
  stopSpeaking();
  expect(speech.stop).toHaveBeenCalledTimes(2);
});

test('"सेव हो गया" after a save, only when the phone can say it', async () => {
  await saySaved();
  expect(speech.speak).toHaveBeenCalledWith('सेव हो गया', expect.anything());
  speech.speak.mockClear();
  setCurrentLang('en');
  await saySaved();
  setCurrentLang('hi');
  resetSpeech();
  voices.splice(0, voices.length);
  await saySaved();
  expect(speech.speak).not.toHaveBeenCalled();
});

test('the home screen says the worker\'s name and hours', () => {
  expect(SCREEN_HELP.home('रमेश', 4)).toMatch(/^नमस्ते रमेश। आज 4 घंटे/);
});
