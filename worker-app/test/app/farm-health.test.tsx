import { render, screen, userEvent } from '@testing-library/react-native';
import FarmHealthScreen from '../../src/app/farm-health';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { FarmHealthView } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: { view: FarmHealthView | null; error: string | null; offline: boolean; refresh: jest.Mock; week: unknown } = {
  view: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
  week: undefined,
};
jest.mock('../../src/lib/useFarmHealth', () => ({
  ...jest.requireActual('../../src/lib/useFarmHealth'),
  useFarmHealth: (week: unknown) => {
    mockData.week = week;
    return mockData;
  },
}));

const report: NonNullable<FarmHealthView['report']> = {
  weekStart: '2026-11-30',
  photos: 12,
  createdAt: '2026-12-07T03:30:00Z',
  overall: 'Okra is doing well; guava needs a look.',
  groups: [
    { key: 'zone:2', label: 'Okra Field', verdict: 'improving', summary: 'Taller, even rows.', checks: ['Weed the east edge'], photos: [{ url: 'https://api/x1', date: '2026-12-01', seen: 'okra' }] },
    { key: 'crop:5', label: 'Guava', verdict: 'attention', summary: 'Some fruit borer holes.', checks: [], photos: [] },
    { key: 'farm', label: 'Whole farm', verdict: 'steady', summary: 'Mulch holding.', checks: [], photos: [] },
    { key: 'zone:9', label: 'Beds', verdict: 'new', summary: 'First look.', checks: [], photos: [] },
  ],
  mismatches: ['2026-12-02 Harvest: Guava: scale shows 16.9 kg, 17 kg was typed in'],
};

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { view: null, error: null, offline: false, week: undefined });
});

test('waits for the sign-in, and signed out goes to the start', async () => {
  ownerState.ready = false;
  const r = await render(<FarmHealthScreen />);
  expect(r.toJSON()).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<FarmHealthScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('loading, then the latest report with verdicts, checks and weights to check', async () => {
  const r = await render(<FarmHealthScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  expect(mockData.week).toBeNull();
  mockData.view = { report, weeks: ['2026-11-30'] };
  await r.rerender(<FarmHealthScreen />);
  expect(screen.getByText('Week of 30 Nov – 6 Dec')).toBeOnTheScreen();
  expect(screen.getByTestId('health-overall')).toHaveTextContent('Okra is doing well; guava needs a look.');
  expect(screen.getByText('From 12 photos')).toBeOnTheScreen();
  expect(screen.getByText('Improving')).toBeOnTheScreen();
  expect(screen.getByText('Needs attention')).toBeOnTheScreen();
  expect(screen.getByText('Steady')).toBeOnTheScreen();
  expect(screen.getByText('New this week')).toBeOnTheScreen();
  expect(screen.getByText('• Weed the east edge')).toBeOnTheScreen();
  expect(screen.getByRole('imagebutton', { name: 'Okra Field 1 of 1, open' })).toBeOnTheScreen();
  expect(screen.getByText('Check these weights')).toBeOnTheScreen();
  // One week only: no week chips.
  expect(screen.queryByRole('button', { name: '30 Nov – 6 Dec' })).not.toBeOnTheScreen();
});

test('picks another week', async () => {
  mockData.view = { report: { ...report, mismatches: [] }, weeks: ['2026-11-30', '2026-11-23'] };
  await render(<FarmHealthScreen />);
  expect(screen.queryByText('Check these weights')).not.toBeOnTheScreen();
  expect(screen.getByRole('button', { name: '30 Nov – 6 Dec' })).toBeSelected();
  await userEvent.setup().press(screen.getByRole('button', { name: '23 Nov – 29 Nov' }));
  expect(mockData.week).toBe('2026-11-23');
});

test('a week with no report keeps that week chosen', async () => {
  mockData.view = { report: null, weeks: ['2026-11-30', '2026-11-23'] };
  await render(<FarmHealthScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: '23 Nov – 29 Nov' }));
  expect(screen.getByRole('button', { name: '23 Nov – 29 Nov' })).toBeSelected();
});

test('before the first report: says when it comes', async () => {
  mockData.view = { report: null, weeks: [] };
  await render(<FarmHealthScreen />);
  expect(screen.getByText('No report yet')).toBeOnTheScreen();
});

test('when reports are off for the farm: says so instead of promising Monday', async () => {
  mockData.view = { on: false, report: null, weeks: [] };
  await render(<FarmHealthScreen />);
  expect(screen.getByText('Weekly report is off')).toBeOnTheScreen();
  expect(screen.queryByText('No report yet')).not.toBeOnTheScreen();
});

test('an error offers to try again; offline shows the grey line', async () => {
  mockData.error = 'Not allowed';
  const r = await render(<FarmHealthScreen />);
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole('button', { name: /Try again/ }));
  expect(mockData.refresh).toHaveBeenCalledTimes(1);
  Object.assign(mockData, { error: null, offline: true });
  await r.rerender(<FarmHealthScreen />);
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalledTimes(2);
});

test('Back goes to More', async () => {
  const user = userEvent.setup();
  await render(<FarmHealthScreen />);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.replace).toHaveBeenCalledWith('/more');
});
