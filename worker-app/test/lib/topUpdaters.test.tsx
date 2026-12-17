import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, waitFor } from '@testing-library/react-native';
import { starItems, trophySpeech, useTopUpdaters, weekLabel, weekSpeech, type Star, type TopUpdaters } from '../../src/lib/topUpdaters';

export const raju: Star = { id: 'w1', name: 'Raju', kind: 'worker', total: 20, counts: { work: 14, harvest: 0, sale: 0, photo: 6, tree: 0, planting: 0, task: 0 } };
const answer: TopUpdaters = { from: '2026-12-07', to: '2026-12-13', workers: [raju], managers: [], me: raju };

beforeEach(async () => {
  await AsyncStorage.clear();
});

test('lists only the kinds saved, in a fixed order, and says them in Hindi', () => {
  expect(starItems(raju).map((k) => [k.emoji, k.hi, k.n])).toEqual([
    ['🧑‍🌾', 'काम', 14],
    ['📷', 'फ़ोटो', 6],
  ]);
  expect(trophySpeech(raju)).toBe('शाबाश Raju! पिछले हफ़्ते आपने सबसे ज़्यादा काम दर्ज किया। काम 14, फ़ोटो 6। ऐसे ही लिखते रहिए।');
  expect(weekSpeech('Kamla', { total: 3, counts: { ...raju.counts, work: 2, photo: 0, harvest: 1 } })).toBe('शाबाश Kamla! पिछले हफ़्ते आपने 3 एंट्री दर्ज कीं। काम 2, तुड़ाई 1। धन्यवाद।')
  expect(weekLabel(answer, new Date('2026-12-17T06:00:00Z'))).toBe('7 Dec – 13 Dec');
});

test('shows the saved copy, then the answer, and keeps the copy with no signal', async () => {
  await AsyncStorage.setItem('k', JSON.stringify({ ...answer, me: null }));
  const load = jest.fn(async () => answer);
  const { result } = await renderHook(() => useTopUpdaters(load, 'k'));
  await waitFor(() => expect(result.current?.me?.name).toBe('Raju'));
  const failing = jest.fn(() => {
    throw new Error('no api');
  });
  const offline = await renderHook(() => useTopUpdaters(failing, 'k'));
  await waitFor(() => expect(offline.result.current?.from).toBe('2026-12-07'));
  expect(failing).toHaveBeenCalled();
});

test('asks nothing until signed in, and ignores an answer that comes after leaving', async () => {
  const load = jest.fn(async () => answer);
  const { result } = await renderHook(() => useTopUpdaters(load, null));
  expect(result.current).toBeNull();
  expect(load).not.toHaveBeenCalled();
  let finish: (a: TopUpdaters) => void = () => undefined;
  const slow = jest.fn(() => new Promise<TopUpdaters>((r) => (finish = r)));
  const r = await renderHook(() => useTopUpdaters(slow, 'k2'));
  await waitFor(() => expect(slow).toHaveBeenCalled());
  await r.unmount();
  finish(answer);
  await new Promise((done) => setTimeout(done, 10));
  expect(await AsyncStorage.getItem('k2')).toBeNull();
});
