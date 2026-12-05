import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { finishIntro, introAfterSignIn, ownerSlides, useIntroState, WORKER_SLIDES } from '../../src/lib/intro';
import { KEYS } from '../../src/lib/storage';
import { managerFarm, ownerFarm } from '../mocks/owner';

beforeEach(async () => {
  await AsyncStorage.clear();
});

test('a sign-in asks for the intro; finishing remembers the person once', async () => {
  await introAfterSignIn('worker');
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.intro)) as string)).toEqual({ pending: 'worker', seen: [] });
  await finishIntro('worker:w1');
  await introAfterSignIn('owner');
  await finishIntro('worker:w1');
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.intro)) as string)).toEqual({ pending: null, seen: ['worker:w1'] });
});

test('a broken saved value counts as nothing saved', async () => {
  await AsyncStorage.setItem(KEYS.intro, JSON.stringify({ pending: 'owner' }));
  await finishIntro('owner:f1');
  expect(JSON.parse((await AsyncStorage.getItem(KEYS.intro)) as string)).toEqual({ pending: null, seen: ['owner:f1'] });
});

test('useIntroState reads the saved state and follows changes', async () => {
  await AsyncStorage.setItem(KEYS.intro, JSON.stringify({ pending: null, seen: ['worker:w9'] }));
  const { result, unmount } = await renderHook(() => useIntroState());
  await waitFor(() => expect(result.current.seen).toEqual(['worker:w9']));
  await act(() => introAfterSignIn('owner'));
  expect(result.current.pending).toBe('owner');
  await unmount();
});

test('worker cards come in English and Hindi', () => {
  expect(WORKER_SLIDES).toHaveLength(3);
  for (const s of WORKER_SLIDES) expect(s.titleHi && s.bodyHi).toBeTruthy();
});

test('owner cards follow what the role can do', () => {
  expect(ownerSlides(ownerFarm).map((s) => s.title)).toEqual(['Today on the farm', 'Add in one tap', 'Setup is under More']);
  expect(ownerSlides(managerFarm).map((s) => s.title)).toEqual(['Today on the farm', 'Add in one tap', 'Everything else is under More']);
  expect(ownerSlides({ ...ownerFarm, role: 'viewer' }).map((s) => s.title)).toEqual(['Today on the farm', 'Look around', 'Everything else is under More']);
  expect(ownerSlides({ ...ownerFarm, role: 'office' }).map((s) => s.title)).toEqual(['Workers', 'Hours', 'Everything else is under More']);
});
