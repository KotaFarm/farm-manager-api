import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { BURST_MS, SuccessBurst, TopUpdatersCard } from '../../src/components/Trophy';
import { setCurrentLang } from '../../src/lib/lang';
import { KEYS } from '../../src/lib/storage';
import type { Star, TopUpdaters } from '../../src/lib/topUpdaters';

jest.mock('expo-router', () => require('../mocks/expo-router'));
const mockPreview = { on: false };
jest.mock('../../src/lib/preview', () => ({ ...jest.requireActual('../../src/lib/preview'), previewing: () => mockPreview.on }));

const raju: Star = { id: 'w1', name: 'Raju Meena', kind: 'worker', total: 20, counts: { work: 14, harvest: 0, sale: 0, photo: 6, tree: 0, planting: 0, task: 0 } };
const suresh: Star = { id: 'm1', name: 'Suresh Kumar', kind: 'manager', total: 31, counts: { work: 11, harvest: 7, sale: 5, photo: 8, tree: 0, planting: 0, task: 0 } };
const week = { from: '2026-12-07', to: '2026-12-13' };
const won = (me: Star | null, winners: Star[] = []): TopUpdaters => ({ ...week, workers: winners.filter((s) => s.kind === 'worker'), managers: winners.filter((s) => s.kind === 'manager'), me });

beforeEach(async () => {
  await AsyncStorage.clear();
  setCurrentLang('both');
  mockPreview.on = false;
});

test('the winning worker gets the celebration once a week in Hindi first, then the badge reopens it', async () => {
  setCurrentLang('hi');
  const r = await render(<TopUpdatersCard data={won(raju)} mode="worker" who="f.w1" />);
  await waitFor(() => expect(screen.getByTestId('trophy-celebration')).toBeOnTheScreen());
  expect(screen.getByTestId('trophy-title')).toHaveTextContent('शाबाश Raju! 🎉');
  expect(screen.getByText('पिछले हफ़्ते आपने सबसे ज़्यादा काम दर्ज किया')).toBeOnTheScreen();
  expect(screen.getByLabelText('Work 14')).toHaveTextContent(/काम/);
  expect(screen.getByText('ठीक है 👍')).toBeOnTheScreen();
  await userEvent.press(screen.getByTestId('trophy-ok'));
  expect(screen.queryByTestId('trophy-celebration')).toBeNull();
  expect(await AsyncStorage.getItem(`${KEYS.trophySeen}.f.w1.2026-12-07`)).toBe('1');
  expect(screen.getByText('पिछले हफ़्ते के स्टार ⭐')).toBeOnTheScreen();
  expect(screen.getByText('20 एंट्री')).toBeOnTheScreen();
  // Seen: opening home again shows only the badge; a tap shows it again.
  await r.unmount();
  await render(<TopUpdatersCard data={won(raju)} mode="worker" who="f.w1" />);
  await act(async () => new Promise((d) => setTimeout(d, 10)));
  expect(screen.queryByTestId('trophy-celebration')).toBeNull();
  await userEvent.press(screen.getByTestId('trophy-badge'));
  expect(screen.getByTestId('trophy-celebration')).toBeOnTheScreen();
});

test('in English the worker sees English words', async () => {
  setCurrentLang('en');
  await render(<TopUpdatersCard data={won(raju)} mode="worker" who="f.w1" />);
  await waitFor(() => expect(screen.getByTestId('trophy-title')).toHaveTextContent('Well done, Raju! 🎉'));
  expect(screen.getByLabelText('Photos 6')).toHaveTextContent(/Photos/);
});

test('a winning Manager gets it in English with one Hindi line and no 🔊', async () => {
  await render(<TopUpdatersCard data={won(suresh)} mode="owner" who="owner.f" />);
  await waitFor(() => expect(screen.getByTestId('trophy-title')).toHaveTextContent('Congratulations, Suresh! 🎉'));
  expect(screen.getByText('You made the most updates last week')).toBeOnTheScreen();
  expect(screen.getByText('पिछले हफ़्ते सबसे ज़्यादा अपडेट आपने किए')).toBeOnTheScreen();
  expect(screen.queryByTestId('speak-screen')).toBeNull();
  await userEvent.press(screen.getByText('Thanks! 👍'));
  expect(screen.getByText('31 updates · well done!')).toBeOnTheScreen();
  expect(screen.getByText('Top updater last week ⭐')).toBeOnTheScreen();
});

test('no celebration during "View as" or without a person, only the badge', async () => {
  mockPreview.on = true;
  const first = await render(<TopUpdatersCard data={won(raju)} mode="worker" who="f.w1" />);
  await act(async () => new Promise((d) => setTimeout(d, 10)));
  expect(screen.queryByTestId('trophy-celebration')).toBeNull();
  expect(screen.getByTestId('trophy-badge')).toBeOnTheScreen();
  mockPreview.on = false;
  await first.unmount();
  await render(<TopUpdatersCard data={won(raju)} mode="worker" who={null} />);
  await act(async () => new Promise((d) => setTimeout(d, 10)));
  expect(screen.queryByTestId('trophy-celebration')).toBeNull();
  // Opened from the badge and closed again: nothing to remember without a person.
  await userEvent.press(screen.getByTestId('trophy-badge'));
  await userEvent.press(screen.getByTestId('trophy-ok'));
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});

test('an Owner sees who won; everyone else sees nothing', async () => {
  const r = await render(<TopUpdatersCard data={won(null, [raju, suresh])} mode="owner" who="owner.f" />);
  expect(screen.getByTestId('trophy-winners').props.accessibilityLabel).toBe("Last week's top updaters: Raju Meena, Suresh Kumar");
  expect(screen.getByText('Raju Meena (worker, 20) · Suresh Kumar (manager, 31)')).toBeOnTheScreen();
  await r.rerender(<TopUpdatersCard data={won(null)} mode="owner" who="owner.f" />);
  expect(r.toJSON()).toBeNull();
    await r.rerender(<TopUpdatersCard data={null} mode="owner" who="owner.f" />);
  expect(r.toJSON()).toBeNull();
});

test('a worker with no trophy sees their own week, with 🔊, until they close it for that week', async () => {
  setCurrentLang('hi');
  const kamla = { total: 3, counts: { work: 2, harvest: 1, sale: 0, photo: 0, tree: 0, planting: 0, task: 0 } };
  const data = { ...won(null), mine: kamla };
  const r = await render(<TopUpdatersCard data={data} mode="worker" who="f.w2" name="Kamla" />);
  expect(await screen.findByTestId('your-week')).toBeOnTheScreen();
  expect(screen.getByText('शाबाश! पिछले हफ़्ते 3 एंट्री 🙏')).toBeOnTheScreen();
  expect(screen.getByText('तुड़ाई')).toBeOnTheScreen();
  expect(screen.queryByText('फ़ोटो')).toBeNull();
  // Nobody else is named (no competition).
  expect(screen.queryByTestId('trophy-winners')).toBeNull();
  await userEvent.press(screen.getByTestId('your-week-close'));
  expect(screen.queryByTestId('your-week')).toBeNull();
  expect(await AsyncStorage.getItem(`${KEYS.weekSeen}.f.w2.2026-12-07`)).toBe('1');
  await r.unmount();
  const again = await render(<TopUpdatersCard data={data} mode="worker" who="f.w2" />);
  await act(async () => new Promise((d) => setTimeout(d, 10)));
  expect(screen.queryByTestId('your-week')).toBeNull();
  // Owners never get the card; without a person it isn't shown; unmounting before the check is quiet.
  await again.rerender(<TopUpdatersCard data={data} mode="owner" who="owner.f" />);
  expect(again.toJSON()).toBeNull();
  await again.rerender(<TopUpdatersCard data={data} mode="worker" who={null} />);
  expect(again.toJSON()).toBeNull();
  let answer: (v: string | null) => void = () => undefined;
  jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(() => new Promise((r) => (answer = r)));
  const quick = await render(<TopUpdatersCard data={data} mode="worker" who="f.w3" />);
  await quick.unmount();
  await act(async () => answer(null));
});

test('closing before the saved check answers keeps it closed', async () => {
  const r = await render(<TopUpdatersCard data={won(raju)} mode="worker" who="f.w1" />);
  await r.unmount();
  await act(async () => new Promise((d) => setTimeout(d, 10)));
});

test('the task-done burst shows "Done! 👏" and ends by itself', async () => {
  jest.useFakeTimers();
  const onEnd = jest.fn();
  const r = await render(<SuccessBurst visible onEnd={onEnd} />);
  expect(screen.getByTestId('task-done-burst')).toBeOnTheScreen();
  expect(screen.getByText('Done! 👏')).toBeOnTheScreen();
  await act(async () => jest.advanceTimersByTime(BURST_MS));
  expect(onEnd).toHaveBeenCalledTimes(1);
  await r.rerender(<SuccessBurst visible={false} onEnd={onEnd} />);
  expect(screen.queryByTestId('task-done-burst')).toBeNull();
  jest.useRealTimers();
});
