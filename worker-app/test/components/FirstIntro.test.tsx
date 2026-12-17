import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { FirstIntro } from '../../src/components/FirstIntro';
import * as Speech from 'expo-speech';
import { introAfterSignIn, WORKER_SLIDES } from '../../src/lib/intro';
import { resetSpeech } from '../../src/lib/speak';
import { voices } from '../mocks/expo-speech';
import { setCurrentLang } from '../../src/lib/lang';
import { KEYS } from '../../src/lib/storage';
import { ownerFarm, ownerState } from '../mocks/owner';
import { session, state } from '../mocks/session';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));

const saved = async () => JSON.parse((await AsyncStorage.getItem(KEYS.intro)) as string);

beforeEach(async () => {
  await AsyncStorage.clear();
  ownerState.farm = null;
  ownerState.viewAs = null;
  state.session = null;
  setCurrentLang('both');
});

test('nothing shows until a sign-in asks for it', async () => {
  state.session = session;
  await render(<FirstIntro />);
  expect(screen.queryByTestId('first-intro')).toBeNull();
});

test('a worker sees three cards in English and Hindi, then Start remembers them', async () => {
  const user = userEvent.setup();
  state.session = session;
  await introAfterSignIn('worker');
  await render(<FirstIntro />);
  expect(await screen.findByText('Add your work')).toBeOnTheScreen();
  expect(screen.getByText('अपना काम जोड़ें')).toBeOnTheScreen();
  expect(screen.getByLabelText('1 of 3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'आगे · Next' }));
  expect(screen.getByText('Send photos')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'आगे · Next' }));
  expect(screen.getByText('No signal? No problem')).toBeOnTheScreen();
  // No Skip on the last card.
  expect(screen.queryByRole('link', { name: 'छोड़ें · Skip' })).toBeNull();
  await user.press(screen.getByRole('button', { name: 'शुरू करें · Start' }));
  await waitFor(() => expect(screen.queryByTestId('first-intro')).toBeNull());
  expect(await saved()).toEqual({ pending: null, seen: ['worker:w1'] });
});

test('worker cards have a big picture, and 🔊 reads the card in Hindi', async () => {
  resetSpeech();
  voices.splice(0, voices.length, { language: 'hi-IN' });
  const user = userEvent.setup();
  state.session = session;
  await introAfterSignIn('worker');
  await render(<FirstIntro />);
  expect(await screen.findByTestId('intro-picture')).toHaveTextContent(WORKER_SLIDES[0].picture as string);
  await user.press(await screen.findByTestId('speak-screen'));
  expect(Speech.speak).toHaveBeenLastCalledWith(`${WORKER_SLIDES[0].titleHi}। ${WORKER_SLIDES[0].bodyHi}`, expect.objectContaining({ language: 'hi-IN' }));
  await user.press(screen.getByRole('button', { name: 'आगे · Next' }));
  expect(screen.getByTestId('intro-picture')).toHaveTextContent('📷');
  voices.splice(0, voices.length);
});

test('an owner gets English-only cards for their role and can skip', async () => {
  const user = userEvent.setup();
  ownerState.farm = ownerFarm;
  await introAfterSignIn('owner');
  await render(<FirstIntro />);
  expect(await screen.findByText('Today on the farm')).toBeOnTheScreen();
  // Owner cards keep their icon and have no 🔊.
  expect(screen.queryByTestId('intro-picture')).toBeNull();
  expect(screen.queryByTestId('speak-screen')).toBeNull();
  await user.press(screen.getByRole('link', { name: 'Skip' }));
  await waitFor(() => expect(screen.queryByTestId('first-intro')).toBeNull());
  expect(await saved()).toEqual({ pending: null, seen: ['owner:f1'] });
});

test('the back button closes it too', async () => {
  setCurrentLang('en');
  state.session = session;
  await introAfterSignIn('worker');
  await render(<FirstIntro />);
  await screen.findByText('Add your work');
  expect(screen.queryByText('अपना काम जोड़ें')).toBeNull();
  // Android's back button: the modal's onRequestClose.
  let node = screen.getByTestId('first-intro') as { parent: unknown; props: { onRequestClose?: () => void } } | null;
  while (node && !node.props.onRequestClose) node = node.parent as typeof node;
  await act(() => node?.props.onRequestClose?.());
  await waitFor(() => expect(screen.queryByTestId('first-intro')).toBeNull());
});

test('someone who has seen it signs in again: it stays closed and the request is cleared', async () => {
  state.session = session;
  await AsyncStorage.setItem(KEYS.intro, JSON.stringify({ pending: 'worker', seen: ['worker:w1'] }));
  await render(<FirstIntro />);
  await waitFor(async () => expect((await saved()).pending).toBeNull());
  expect(screen.queryByTestId('first-intro')).toBeNull();
});

test('never during "View as", and waits for the sign-in to land', async () => {
  ownerState.farm = ownerFarm;
  ownerState.viewAs = { role: 'viewer' };
  await introAfterSignIn('owner');
  const { rerender } = await render(<FirstIntro />);
  expect(screen.queryByTestId('first-intro')).toBeNull();
  // Owner sign-in asked, but the farm isn't there yet.
  ownerState.viewAs = null;
  ownerState.farm = null;
  await rerender(<FirstIntro />);
  expect(screen.queryByTestId('first-intro')).toBeNull();
  // A worker sign-in asked, but no worker login yet.
  await act(() => introAfterSignIn('worker'));
  await rerender(<FirstIntro />);
  expect(screen.queryByTestId('first-intro')).toBeNull();
  expect((await saved()).pending).toBe('worker');
});
