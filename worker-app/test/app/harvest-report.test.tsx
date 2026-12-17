import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import HarvestReportScreen from '../../src/app/harvest-report';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { HarvestShare, HarvestShareSaved, HarvestShareStatus } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-12-16' }));

const mockData: {
  allowed: boolean;
  status: HarvestShareStatus | null;
  report: HarvestShare | null;
  error: string | null;
  busy: boolean;
  make: jest.Mock;
  saved: HarvestShareSaved[] | null;
  open: jest.Mock;
  remove: jest.Mock;
} = {
  allowed: true,
  status: null,
  report: null,
  error: null,
  busy: false,
  make: jest.fn(),
  saved: null,
  open: jest.fn(),
  remove: jest.fn(),
};
const mockShare = jest.fn();
jest.mock('../../src/lib/harvestReport', () => ({
  ...jest.requireActual('../../src/lib/harvestReport'),
  useHarvestReport: () => mockData,
  shareReport: (...a: unknown[]) => mockShare(...a),
}));

const report: HarvestShare = {
  url: 'https://api/v1/photos?p=a.png',
  from: '2026-10-01',
  to: '2026-12-16',
  title: 'Autumn harvest',
  headline: 'Okra led.',
  highlights: ['A', 'B'],
  weightKg: 160,
  ai: true,
  left: 6,
  perWeek: 10,
};

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { allowed: true, status: null, report: null, error: null, busy: false, saved: null });
});

test('waits for the sign-in; signed out goes to the start, a Viewer back to Best months', async () => {
  ownerState.ready = false;
  const r = await render(<HarvestReportScreen />);
  expect(r.toJSON()).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<HarvestReportScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = ownerFarm;
  mockData.allowed = false;
  await r.rerender(<HarvestReportScreen />);
  expect(screen.getByText('redirect:/harvest-months')).toBeOnTheScreen();
});

test('picks days by quick pick or calendar and makes the report', async () => {
  mockData.status = { perWeek: 10, used: 3, left: 7, resetsAt: '', ai: true };
  await render(<HarvestReportScreen />);
  const user = userEvent.setup();
  expect(screen.getByTestId('reports-left')).toHaveTextContent('7 of 10 reports left this week · words written with AI');
  // Last 3 months by default.
  await user.press(screen.getByTestId('make-report'));
  // With the best photos by default; the switch turns them off.
  expect(mockData.make).toHaveBeenCalledWith('2026-10-01', '2026-12-16', true);
  await fireEvent(screen.getByTestId('photos-switch'), 'valueChange', false);
  await user.press(screen.getByText('Last month'));
  await user.press(screen.getByTestId('make-report'));
  expect(mockData.make).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30', false);
  await fireEvent(screen.getByTestId('photos-switch'), 'valueChange', true);
  // From after To moves To; To before From moves From.
  await user.press(screen.getByText('This month'));
  await user.press(screen.getByTestId('day-to'));
  await user.press(screen.getByLabelText('2026-12-02'));
  await user.press(screen.getByTestId('day-from'));
  await user.press(screen.getByLabelText('2026-12-05'));
  await user.press(screen.getByTestId('make-report'));
  expect(mockData.make).toHaveBeenLastCalledWith('2026-12-05', '2026-12-05', true);
  await user.press(screen.getByTestId('day-to'));
  await user.press(screen.getByLabelText('2026-12-02'));
  await user.press(screen.getByTestId('make-report'));
  expect(mockData.make).toHaveBeenLastCalledWith('2026-12-02', '2026-12-02', true);
  await user.press(screen.getByTestId('day-to'));
  await user.press(screen.getByLabelText('2026-12-09'));
  await user.press(screen.getByTestId('day-from'));
  await user.press(screen.getByLabelText('2026-12-01'));
  await user.press(screen.getByTestId('make-report'));
  expect(mockData.make).toHaveBeenLastCalledWith('2026-12-01', '2026-12-09', true);
  await user.press(screen.getByTestId('day-from'));
  await user.press(screen.getByLabelText('Close calendar'));
  // Tapping the picked quick pick again changes nothing.
  await user.press(screen.getByText('This year'));
  await user.press(screen.getByText('This year'));
  await user.press(screen.getByTestId('make-report'));
  expect(mockData.make).toHaveBeenLastCalledWith('2026-01-01', '2026-12-16', true);
  await user.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByLabelText('Back'));
  expect(router.replace).toHaveBeenCalledWith('/harvest-months');
});

test('busy, refused and used up', async () => {
  mockData.busy = true;
  mockData.error = 'Your farm has made 10 harvest reports this week.';
  const r = await render(<HarvestReportScreen />);
  expect(screen.getByText(/Making the picture/)).toBeOnTheScreen();
  expect(screen.getByText('Your farm has made 10 harvest reports this week.')).toBeOnTheScreen();
  Object.assign(mockData, { busy: false, error: null, status: { perWeek: 10, used: 10, left: 0, resetsAt: '', ai: false } });
  await r.rerender(<HarvestReportScreen />);
  expect(screen.getByTestId('reports-left')).toHaveTextContent('All 10 reports used this week. More from Monday.');
  // Still enabled: a saved report for the same days comes back free.
  expect(screen.getByTestId('make-report')).toBeEnabled();
  // No AI: no photos switch, and none asked for.
  expect(screen.queryByTestId('photos-switch')).toBeNull();
});

test('says when no photo was good enough', async () => {
  mockData.status = { perWeek: 10, used: 3, left: 7, resetsAt: '', ai: true };
  mockData.report = { ...report, photos: 0 };
  const r = await render(<HarvestReportScreen />);
  // Not asked on this visit yet: nothing to say.
  expect(screen.queryByTestId('no-photos')).toBeNull();
  await userEvent.setup().press(screen.getByTestId('make-report'));
  expect(screen.getByTestId('no-photos')).toHaveTextContent('No photo from these days was good enough to add.');
  mockData.report = { ...report, photos: 2 };
  await r.rerender(<HarvestReportScreen />);
  expect(screen.queryByTestId('no-photos')).toBeNull();
});

test('shows the picture and shares it', async () => {
  mockData.report = report;
  await render(<HarvestReportScreen />);
  expect(screen.getByText('Make a new report')).toBeOnTheScreen();
  const picture = screen.getByLabelText('Autumn harvest: Okra led.');
  await fireEvent(picture, 'load', { nativeEvent: { source: { width: 1080, height: 1800 } } });
  expect(picture).toHaveStyle({ aspectRatio: 0.6 });
  await fireEvent(picture, 'load', { nativeEvent: { source: { width: 1080, height: 1350 } } });
  expect(picture).toHaveStyle({ aspectRatio: 0.8 });
  await fireEvent(picture, 'load', { nativeEvent: {} });
  const user = userEvent.setup();
  mockShare.mockResolvedValueOnce('link');
  await user.press(screen.getByTestId('share-report'));
  expect(mockShare).toHaveBeenCalledWith(report);
  expect(screen.getByText('Link to the picture shared. It works for about a week.')).toBeOnTheScreen();
  mockShare.mockResolvedValueOnce('saved');
  await user.press(screen.getByTestId('share-report'));
  expect(screen.getByText('Picture saved to your downloads.')).toBeOnTheScreen();
  mockShare.mockResolvedValueOnce('shared');
  await user.press(screen.getByTestId('share-report'));
  expect(screen.queryByText('Picture saved to your downloads.')).not.toBeOnTheScreen();
  mockShare.mockRejectedValueOnce(new Error('offline'));
  await user.press(screen.getByTestId('share-report'));
  expect(screen.getByText('Couldn’t share the picture. Check the signal and try again.')).toBeOnTheScreen();
});

test('lists saved reports to open again or delete, and says when a report was a saved one', async () => {
  const saved: HarvestShareSaved[] = [
    { id: '5', from: '2026-10-01', to: '2026-12-15', title: 'Autumn harvest', headline: 'h', weightKg: 160.5, photos: 2, ai: true, url: 'https://api/a.png', madeOn: '2026-12-16' },
    { id: '6', from: '2026-11-01', to: '2026-11-30', title: 'November', headline: 'h', weightKg: 40, photos: 1, ai: true, url: 'https://api/b.png', madeOn: '2026-12-01' },
    { id: '7', from: '2026-09-01', to: '2026-09-30', title: 'September', headline: 'h', weightKg: 12, photos: 0, ai: false, url: 'https://api/c.png', madeOn: '2026-10-01' },
  ];
  mockData.saved = saved;
  const r = await render(<HarvestReportScreen />);
  const user = userEvent.setup();
  expect(screen.getByText('Saved reports')).toBeOnTheScreen();
  expect(screen.getByText(/160.5 kg · 2 photos · made/)).toBeOnTheScreen();
  expect(screen.getByText(/40 kg · 1 photo · made/)).toBeOnTheScreen();
  expect(screen.getByText(/^12 kg · made/)).toBeOnTheScreen();
  await user.press(screen.getByTestId('saved-5'));
  expect(mockData.open).toHaveBeenCalledWith(saved[0]);
  // Delete asks once more before it happens.
  await user.press(screen.getAllByLabelText('Delete')[1]);
  expect(mockData.remove).not.toHaveBeenCalled();
  await user.press(screen.getByLabelText('Delete for good?'));
  expect(mockData.remove).toHaveBeenCalledWith(saved[1]);
  mockData.report = { ...report, cached: true };
  await r.rerender(<HarvestReportScreen />);
  expect(screen.getByTestId('report-cached')).toHaveTextContent('A saved report for these days. Not counted in this week’s reports.');
  mockData.saved = [];
  await r.rerender(<HarvestReportScreen />);
  expect(screen.queryByTestId('saved-reports')).toBeNull();
});
