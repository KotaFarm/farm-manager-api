import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { FeatureTip } from '../../src/components/FeatureTip';
import { KEYS } from '../../src/lib/storage';
import { resetTipSession, WHATS_NEW, type FeatureNews } from '../../src/lib/whatsNew';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const saved = async () => JSON.parse(((await AsyncStorage.getItem(KEYS.whatsNew)) as string) ?? 'null');
const item = (over: Partial<FeatureNews> = {}): FeatureNews => ({
  id: 'x',
  announce: true,
  applies: () => true,
  icon: 'star',
  title: 'New: X',
  body: 'X does things.',
  ...over,
});

beforeEach(async () => {
  await AsyncStorage.clear();
  resetTipSession();
  ownerState.farm = ownerFarm;
  ownerState.viewAs = null;
});

test('a key feature shows once next to its control, is seen at once, and closes', async () => {
  const user = userEvent.setup();
  await AsyncStorage.setItem(KEYS.whatsNew, JSON.stringify({ 'owner:f1': ['older'], 'owner:f2': ['x'] }));
  const first = await render(<FeatureTip id="2026-12-tell-work" />);
  expect(await screen.findByText('New: say the work')).toBeOnTheScreen();
  await waitFor(async () => expect(await saved()).toEqual({ 'owner:f1': ['older', '2026-12-tell-work'], 'owner:f2': ['x'] }));
  await user.press(screen.getByRole('button', { name: 'Close tip' }));
  expect(screen.queryByTestId('tip-2026-12-tell-work')).toBeNull();
  await first.unmount();
  // Next app session: seen, so never again.
  resetTipSession();
  await render(<FeatureTip id="2026-12-tell-work" />);
  await act(async () => {});
  expect(screen.queryByTestId('tip-2026-12-tell-work')).toBeNull();
});

test('one line: the title; a tap shows the rest and hides it again', async () => {
  const user = userEvent.setup();
  await render(<FeatureTip id="x" items={[item()]} />);
  expect(await screen.findByText('New: X')).toBeOnTheScreen();
  expect(screen.queryByText('X does things.')).toBeNull();
  await user.press(screen.getByRole('button', { name: 'New: X. Tap to read more' }));
  expect(screen.getByText('X does things.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'New: X' }));
  expect(screen.queryByText('X does things.')).toBeNull();
});

test('at most one tip per app session', async () => {
  await render(
    <>
      <FeatureTip id="2026-12-tasks" />
      <FeatureTip id="2026-12-tell-work" />
    </>,
  );
  await waitFor(() => expect(screen.getAllByText(/^New: /)).toHaveLength(1));
  await act(async () => {});
  expect(screen.getAllByText(/^New: /)).toHaveLength(1);
});

test('not for routine changes, people it doesn’t apply to, "View as", or unknown ids', async () => {
  await render(<FeatureTip id="x" items={[item({ announce: false })]} />);
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  await render(<FeatureTip id="2026-12-tell-work" />);
  ownerState.farm = ownerFarm;
  ownerState.viewAs = { role: 'manager' };
  await render(<FeatureTip id="2026-12-tell-work" />);
  ownerState.viewAs = null;
  ownerState.farm = null;
  await render(<FeatureTip id="2026-12-tell-work" />);
  ownerState.farm = ownerFarm;
  await render(<FeatureTip id="nope" />);
  await act(async () => {});
  expect(screen.queryByText(/^New: /)).toBeNull();
  expect(await saved()).toBeNull();
});

test('a screen left before the saved list is read shows nothing', async () => {
  let answer!: (v: string | null) => void;
  jest.spyOn(AsyncStorage, 'getItem').mockReturnValueOnce(new Promise((res) => (answer = res)));
  const r = await render(<FeatureTip id="2026-12-tell-work" />);
  await r.unmount();
  await act(async () => answer(null));
  // Nothing was claimed this session, so the next screen can still show it.
  await render(<FeatureTip id="2026-12-tell-work" />);
  expect(await screen.findByText('New: say the work')).toBeOnTheScreen();
});

test('a big launch is a bottom sheet: Got it, the scrim or back close it', async () => {
  const user = userEvent.setup();
  const big = [item({ big: true })];
  const a = await render(<FeatureTip id="x" items={big} />);
  expect(await screen.findByTestId('sheet-x')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByTestId('sheet-x')).toBeNull();
  await a.unmount();

  for (const close of ['scrim', 'back'] as const) {
    await AsyncStorage.clear();
    resetTipSession();
    const r = await render(<FeatureTip id="x" items={big} />);
    await screen.findByTestId('sheet-x');
    if (close === 'scrim') await user.press(screen.getByLabelText('Close tip'));
    else {
      let node = screen.getByTestId('sheet-x') as { parent: unknown; props: { onRequestClose?: () => void } } | null;
      while (node && !node.props.onRequestClose) node = node.parent as typeof node;
      await act(() => node?.props.onRequestClose?.());
    }
    expect(screen.queryByTestId('sheet-x')).toBeNull();
    await r.unmount();
  }
});

test('every announced item has a unique id and Hindi words for worker screens', () => {
  const ids = WHATS_NEW.map((i) => i.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const i of WHATS_NEW) expect(i.titleHi && i.bodyHi).toBeTruthy();
});
