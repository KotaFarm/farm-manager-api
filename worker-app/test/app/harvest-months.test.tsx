import { render, screen, userEvent } from '@testing-library/react-native';
import HarvestMonthsScreen, { bestLine, cropName, monthLine, monthYear, shortKg, unrecorded } from '../../src/app/harvest-months';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { HarvestMonths } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: { allowed: boolean; view: HarvestMonths | null; error: string | null; offline: boolean; refresh: jest.Mock } = {
  allowed: true,
  view: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
};
jest.mock('../../src/lib/useHarvestMonths', () => ({ useHarvestMonths: () => mockData }));

type Crop = HarvestMonths['crops'][number];
const crop = (cropId: string, name: string, localName: string | null, kg: Record<number, number>, best: number[]): Crop => {
  const months = Array.from({ length: 12 }, (_, i) => {
    const w = kg[i + 1] ?? 0;
    return { month: i + 1, weightKg: w, count: w ? 2 : 0, years: w ? [{ year: 2026, weightKg: w }] : [] };
  });
  return { cropId, name, localName, weightKg: months.reduce((s, m) => s + m.weightKg, 0), count: 0, months, best };
};
const guava = crop('15', 'Guava', 'अमरूद', { 4: 6, 5: 26, 11: 49, 12: 64 }, [12, 11]);
const okra = crop('17', 'Okra', 'भिंडी', { 4: 11.4, 7: 23.3 }, [7]);
const view: HarvestMonths = { since: '2026-02', years: [2026], crops: [guava, okra] };

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(params)) delete params[k];
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { allowed: true, view: null, error: null, offline: false });
});

test('helpers: names, best months, month lines and months with no records', () => {
  expect(monthYear('2026-02')).toBe('Feb 2026');
  expect(cropName(okra)).toBe('भिंडी · Okra');
  expect(cropName({ name: 'Corn', localName: null })).toBe('Corn');
  expect(bestLine(guava)).toBe('Best: Dec, Nov');
  expect(bestLine(crop('1', 'X', null, {}, []))).toBe('No harvests yet');
  const missing = unrecorded(view);
  expect([...missing]).toEqual([1]);
  expect(unrecorded({ since: '2025-07', years: [2025, 2026] }).size).toBe(0);
  expect(unrecorded({ since: null, years: [] }).size).toBe(0);
  expect(monthLine(guava, 12, missing)).toBe('Dec: 64 kg · 2 harvests');
  expect(monthLine(guava, 1, missing)).toBe('Jan: no records yet');
  expect(monthLine(guava, 2, missing)).toBe('Feb: no harvest');
  const twoYears = { ...okra, months: okra.months.map((m) => (m.month === 7 ? { ...m, count: 1, years: [{ year: 2025, weightKg: 1.1 }, { year: 2026, weightKg: 22.2 }] } : m)) };
  expect(monthLine(twoYears, 7, new Set())).toBe('Jul: 23.3 kg · 1 harvest (2025: 1.1 kg · 2026: 22.2 kg)');
});

test('waits for the sign-in; signed out goes to the start, an Admin to More', async () => {
  ownerState.ready = false;
  const r = await render(<HarvestMonthsScreen />);
  expect(r.toJSON()).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = ownerFarm;
  mockData.allowed = false;
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.getByText('redirect:/more')).toBeOnTheScreen();
});

test('loading, offline, refused and empty', async () => {
  const r = await render(<HarvestMonthsScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  mockData.offline = true;
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
  mockData.refresh.mockClear();
  Object.assign(mockData, { offline: false, error: 'Not allowed' });
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByText('Try again'));
  expect(mockData.refresh).toHaveBeenCalled();
  Object.assign(mockData, { error: null, view: { since: null, years: [], crops: [] } });
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.getByText(/No harvests yet/)).toBeOnTheScreen();
});

test('charts the biggest crop first; tap a bar for its month, a crop to chart it', async () => {
  mockData.view = view;
  await render(<HarvestMonthsScreen />);
  expect(screen.getByTestId('best-months')).toHaveTextContent('Best: Dec, Nov');
  expect(screen.getByTestId('month-line')).toHaveTextContent('Dec: 64 kg · 2 harvests');
  expect(screen.getByText('Harvests since Feb 2026. Dark = best months. Tap a crop.')).toBeOnTheScreen();
  const user = userEvent.setup();
  await user.press(screen.getByTestId('bar-5'));
  expect(screen.getByTestId('month-line')).toHaveTextContent('May: 26 kg · 2 harvests');
  await user.press(screen.getByRole('button', { name: 'Okra, Best: Jul' }));
  expect(screen.getByTestId('best-months')).toHaveTextContent('Best: Jul');
  expect(screen.getByTestId('month-line')).toHaveTextContent('Jul: 23.3 kg · 2 harvests');
  // Back: to where it came from, or the Harvest tab.
  await user.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByLabelText('Back'));
  expect(router.replace).toHaveBeenCalledWith('/harvests');
});

test('opens on the crop tapped on Harvest; a crop with no best month shows no month line', async () => {
  params.crop = '17';
  mockData.view = { ...view, since: null, crops: [...view.crops, crop('9', 'Corn', null, {}, [])] };
  const r = await render(<HarvestMonthsScreen />);
  expect(screen.getByTestId('best-months')).toHaveTextContent('Best: Jul');
  expect(screen.queryByText(/Harvests since/)).not.toBeOnTheScreen();
  params.crop = '9';
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.getByTestId('best-months')).toHaveTextContent('No harvests yet');
  expect(screen.queryByTestId('month-line')).not.toBeOnTheScreen();
});

test('Grid shows every crop × month with kilograms; tapping a row charts that crop', async () => {
  mockData.view = view;
  await render(<HarvestMonthsScreen />);
  const user = userEvent.setup();
  await user.press(screen.getByRole('tab', { name: 'Grid' }));
  expect(screen.getByTestId('month-grid')).toBeOnTheScreen();
  expect(screen.queryByTestId('month-chart')).not.toBeOnTheScreen();
  expect(screen.getByText('Kilograms per month since Feb 2026. Darker = more. Tap a crop.')).toBeOnTheScreen();
  expect(screen.getByText('64')).toBeOnTheScreen();
  expect(screen.getByText('23')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra in the grid' }));
  expect(screen.getByTestId('best-months')).toHaveTextContent('Best: Jul');
  mockData.view = { ...view, since: null, crops: [crop('9', 'Corn', null, { 4: 5 }, [4])] };
  await user.press(screen.getByRole('tab', { name: 'Grid' }));
  expect(screen.getByText('Kilograms per month. Darker = more. Tap a crop.')).toBeOnTheScreen();
  expect(screen.getByText('Corn')).toBeOnTheScreen();
});

test('short kilograms for grid cells', () => {
  expect([shortKg(64.2), shortKg(6.34), shortKg(0.2), shortKg(10)]).toEqual(['64', '6.3', '0.2', '10']);
});

test('people who add harvests get "Share a harvest report"; a Viewer does not', async () => {
  mockData.view = view;
  const r = await render(<HarvestMonthsScreen />);
  await userEvent.setup().press(screen.getByTestId('open-harvest-report'));
  expect(router.push).toHaveBeenCalledWith('/harvest-report');
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  await r.rerender(<HarvestMonthsScreen />);
  expect(screen.queryByTestId('open-harvest-report')).not.toBeOnTheScreen();
});
