import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { UsageTracker } from '../../src/components/UsageTracker';
import { api } from '../../src/lib/api';
import { KEYS } from '../../src/lib/storage';
import { USAGE_FLUSH_MS, resetUsage, trackAction } from '../../src/lib/usage';
import { segments } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { session, state } from '../mocks/session';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { sendUsage: jest.fn() } }));
const mockApi = api as unknown as { sendUsage: jest.Mock };

let onChange: (s: AppStateStatus) => void;
const remove = jest.fn();
let tick: () => void;

beforeEach(async () => {
  resetUsage();
  await AsyncStorage.clear();
  mockApi.sendUsage.mockReset().mockResolvedValue(undefined);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = null;
  state.session = null;
  segments.splice(0, segments.length);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, fn) => {
    onChange = fn as (s: AppStateStatus) => void;
    return { remove } as never;
  });
  const realSetInterval = globalThis.setInterval;
  jest.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms: number) => {
    if (ms !== USAGE_FLUSH_MS) return realSetInterval(fn, ms);
    tick = fn;
    return 1 as never;
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const waiting = async () => JSON.parse((await AsyncStorage.getItem(KEYS.usage)) ?? '[]') as { name: string; by: string }[];

test("an owner's screens go to their farm with their Google sign-in", async () => {
  ownerState.farm = ownerFarm;
  segments.push('owner');
  const view = await render(<UsageTracker />);
  // Leaving for the background ends the visit and sends it.
  onChange('background');
  await waitFor(() => expect(mockApi.sendUsage).toHaveBeenCalledWith('gtok', expect.objectContaining({ events: [expect.objectContaining({ kind: 'screen', name: 'owner' })] }), 'f1'));
  onChange('active');
  trackAction('save:sale');
  tick();
  await waitFor(() =>
    expect(mockApi.sendUsage).toHaveBeenLastCalledWith('gtok', expect.objectContaining({ events: [expect.objectContaining({ name: 'save:sale', screen: 'owner' })] }), 'f1'),
  );
  await view.unmount();
  expect(remove).toHaveBeenCalled();
});

test("a worker's go with their login; no signal keeps them", async () => {
  state.session = session;
  segments.push('home');
  mockApi.sendUsage.mockRejectedValue(new Error('No internet connection'));
  await render(<UsageTracker />);
  trackAction('save:work');
  tick();
  await waitFor(() => expect(mockApi.sendUsage).toHaveBeenCalledWith('tok', expect.objectContaining({ events: [expect.objectContaining({ name: 'save:work' })] })));
  expect(await waiting()).toEqual([expect.objectContaining({ name: 'save:work', by: 'worker:w1' })]);
});

test('nothing is kept or sent while nobody is signed in', async () => {
  await render(<UsageTracker />);
  trackAction('save:work');
  expect(globalThis.setInterval).not.toHaveBeenCalledWith(expect.anything(), USAGE_FLUSH_MS);
  expect(await waiting()).toEqual([]);
  expect(mockApi.sendUsage).not.toHaveBeenCalled();
});

test('nothing is noted while an Owner views the app as someone else', async () => {
  ownerState.farm = ownerFarm;
  ownerState.viewAs = { role: 'worker', session };
  try {
    segments.push('home');
    await render(<UsageTracker />);
    trackAction('save:work');
    expect(await waiting()).toEqual([]);
    expect(mockApi.sendUsage).not.toHaveBeenCalled();
  } finally {
    ownerState.viewAs = null;
  }
});
