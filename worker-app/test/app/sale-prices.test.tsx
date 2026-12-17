import { render, screen, userEvent } from '@testing-library/react-native';
import SalePricesScreen, { bestPriceLine, priceLine } from '../../src/app/sale-prices';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { SalePrices } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: { allowed: boolean; view: SalePrices | null; error: string | null; offline: boolean; refresh: jest.Mock } = {
  allowed: true,
  view: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
};
jest.mock('../../src/lib/useSalePrices', () => ({ useSalePrices: () => mockData }));

type Crop = SalePrices['crops'][number];
type Month = Crop['months'][number];
/** month → [₹/kg, kg, sales, low, high] */
const crop = (cropId: string, name: string, localName: string | null, by: Record<number, [number, number, number, number, number]>, best: number[]): Crop => {
  const months: Month[] = Array.from({ length: 12 }, (_, i) => {
    const m = by[i + 1];
    return m
      ? { month: i + 1, perKg: m[0], kg: m[1], count: m[2], low: m[3], high: m[4], thin: m[1] < 1, years: [{ year: 2026, perKg: m[0] }] }
      : { month: i + 1, perKg: null, kg: 0, count: 0, low: null, high: null, thin: false, years: [] };
  });
  return { cropId, name, localName, perKg: 61, kg: months.reduce((s, m) => s + m.kg, 0), count: 0, months, best };
};
const guava = crop('15', 'Guava', 'अमरूद', { 11: [71.83, 32.2, 8, 50, 120], 12: [50, 33.2, 10, 50, 50] }, [11]);
const palak = crop('4', 'Palak', 'पालक', { 8: [35, 2, 2, 30, 40], 11: [115.76, 3.1, 3, 108.11, 120], 12: [50, 0.5, 1, 50, 50] }, [11]);
const view: SalePrices = { since: '2026-08', years: [2026], crops: [guava, palak] };

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(params)) delete params[k];
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { allowed: true, view: null, error: null, offline: false });
});

test('lines: best price, a month with its range, a thin month, no sales and no records', () => {
  const missing = new Set([1, 2, 3, 4, 5, 6, 7]);
  expect(bestPriceLine(palak)).toBe('Best price: Nov');
  expect(bestPriceLine(crop('1', 'X', null, { 5: [90, 0.2, 1, 90, 90] }, []))).toBe('Not enough sold yet to say');
  expect(priceLine(palak, 11, missing)).toBe('Nov: ₹116/kg · 3 sales · ₹108–120');
  expect(priceLine(palak, 12, missing)).toBe('Dec: ₹50/kg · 1 sale · only 0.5 kg sold');
  expect(priceLine(palak, 9, missing)).toBe('Sep: no sales');
  expect(priceLine(palak, 3, missing)).toBe('Mar: no records yet');
  const twoYears = { ...palak, months: palak.months.map((m) => (m.month === 11 ? { ...m, years: [{ year: 2025, perKg: 100 }, { year: 2026, perKg: 115.76 }] } : m)) };
  expect(priceLine(twoYears, 11, new Set())).toBe('Nov: ₹116/kg · 3 sales · ₹108–120 (2025: ₹100 · 2026: ₹116)');
});

test('waits for the sign-in; signed out goes to the start, no sales access to More', async () => {
  ownerState.ready = false;
  const r = await render(<SalePricesScreen />);
  expect(r.toJSON()).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<SalePricesScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = ownerFarm;
  mockData.allowed = false;
  await r.rerender(<SalePricesScreen />);
  expect(screen.getByText('redirect:/more')).toBeOnTheScreen();
});

test('loading, offline, refused and empty', async () => {
  const r = await render(<SalePricesScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  mockData.offline = true;
  await r.rerender(<SalePricesScreen />);
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
  mockData.refresh.mockClear();
  Object.assign(mockData, { offline: false, error: 'Not allowed' });
  await r.rerender(<SalePricesScreen />);
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByText('Try again'));
  expect(mockData.refresh).toHaveBeenCalled();
  Object.assign(mockData, { error: null, view: { since: null, years: [], crops: [] } });
  await r.rerender(<SalePricesScreen />);
  expect(screen.getByText(/No sales with kilograms yet/)).toBeOnTheScreen();
});

test('charts the biggest crop first; tap a bar for its month, a crop to chart it', async () => {
  mockData.view = view;
  await render(<SalePricesScreen />);
  expect(screen.getByTestId('best-price')).toHaveTextContent('Best price: Nov');
  expect(screen.getByTestId('price-line')).toHaveTextContent('Nov: ₹72/kg · 8 sales · ₹50–120');
  expect(screen.getByText('₹72')).toBeOnTheScreen();
  expect(screen.getByText('Average ₹/kg since Aug 2026. Dark = best price. Tap a crop.')).toBeOnTheScreen();
  const user = userEvent.setup();
  await user.press(screen.getByTestId('price-bar-12'));
  expect(screen.getByTestId('price-line')).toHaveTextContent('Dec: ₹50/kg · 10 sales');
  await user.press(screen.getByRole('button', { name: 'Palak, Best price: Nov' }));
  expect(screen.getByTestId('price-line')).toHaveTextContent('Nov: ₹116/kg · 3 sales · ₹108–120');
  await user.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByLabelText('Back'));
  expect(router.replace).toHaveBeenCalledWith('/sales');
});

test('opens on the crop tapped in Sales; a crop with no best month shows no month line', async () => {
  params.crop = '4';
  mockData.view = { ...view, since: null, crops: [...view.crops, crop('9', 'Corn', null, { 5: [40, 0.3, 1, 40, 40] }, [])] };
  const r = await render(<SalePricesScreen />);
  expect(screen.getByTestId('price-line')).toHaveTextContent(/^Nov: ₹116\/kg/);
  expect(screen.queryByText(/since/)).not.toBeOnTheScreen();
  params.crop = '9';
  await r.rerender(<SalePricesScreen />);
  expect(screen.getByTestId('best-price')).toHaveTextContent('Not enough sold yet to say');
  expect(screen.queryByTestId('price-line')).not.toBeOnTheScreen();
});
