import { act, render, screen, userEvent } from '@testing-library/react-native';
import * as Speech from 'expo-speech';
import { SpeakButton } from '../../src/components/SpeakButton';
import { Header, Heading, Screen } from '../../src/components/ui';
import { setCurrentLang } from '../../src/lib/lang';
import { resetSpeech } from '../../src/lib/speak';
import { voices } from '../mocks/expo-speech';

jest.mock('expo-router', () => require('../mocks/expo-router'));

const speech = Speech as jest.Mocked<typeof Speech>;

beforeEach(() => {
  resetSpeech();
  jest.clearAllMocks();
  voices.splice(0, voices.length, { language: 'hi-IN' });
  setCurrentLang('both');
});

test('reads the text aloud; a second tap stops; it shows ▶ again when done; leaving stops it', async () => {
  const { unmount } = await render(<SpeakButton text="क्या काम किया?" color="#000" />);
  await act(async () => undefined);
  await userEvent.press(screen.getByLabelText('Read aloud · सुनें'));
  expect(speech.speak).toHaveBeenCalledWith('क्या काम किया?', expect.objectContaining({ language: 'hi-IN' }));
  await userEvent.press(screen.getByLabelText('Stop reading · रोकें'));
  expect(screen.getByLabelText('Read aloud · सुनें')).toBeOnTheScreen();
  await userEvent.press(screen.getByLabelText('Read aloud · सुनें'));
  const opts = speech.speak.mock.calls[1][1] as { onDone: () => void };
  await act(async () => opts.onDone());
  expect(screen.getByLabelText('Read aloud · सुनें')).toBeOnTheScreen();
  speech.stop.mockClear();
  await unmount();
  expect(speech.stop).toHaveBeenCalled();
});

test('no Hindi voice: no button anywhere', async () => {
  voices.splice(0, voices.length);
  await render(
    <Screen>
      <Header title="Add work" speak="काम जोड़ें" />
      <Heading en="What work?" hi="क्या काम किया?" />
    </Screen>,
  );
  await act(async () => undefined);
  expect(screen.queryByTestId('speak-screen')).toBeNull();
  expect(screen.queryByTestId('speak')).toBeNull();
});

test('worker screens: the header reads the screen and each question has its own 🔊; owner screens have none', async () => {
  await render(
    <Screen>
      <Header title="Add work" speak="काम जोड़ें" />
      <Heading en="What work?" hi="क्या काम किया?" />
      <Heading en="English only" />
    </Screen>,
  );
  await act(async () => undefined);
  await userEvent.press(screen.getByLabelText('Read this screen aloud · सुनें'));
  expect(speech.speak).toHaveBeenLastCalledWith('काम जोड़ें', expect.anything());
  await userEvent.press(screen.getByLabelText('Hear: What work? · सुनें'));
  expect(speech.speak).toHaveBeenLastCalledWith('क्या काम किया?', expect.anything());
  expect(screen.getAllByTestId('speak')).toHaveLength(1);
  await render(
    <Screen mode="owner">
      <Header title="Add work" speak="काम जोड़ें" />
      <Heading en="What work?" hi="क्या काम किया?" />
    </Screen>,
  );
  await act(async () => undefined);
  expect(screen.queryByTestId('speak-screen')).toBeNull();
});
