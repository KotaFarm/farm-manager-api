import { render, screen, userEvent } from '@testing-library/react-native';
import ReportsScreen from '../../src/app/reports';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { LabourReport } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockReport: { report: LabourReport | null; error: string | null; offline: boolean; refresh: jest.Mock; args: unknown[] } = {
  report: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
  args: [],
};
jest.mock('../../src/lib/useLabourReport', () => ({
  ...jest.requireActual('../../src/lib/useLabourReport'),
  useLabourReport: (...args: unknown[]) => {
    mockReport.args = args;
    return mockReport;
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.name = 'Gagan Mani';
  Object.assign(mockReport, { report: null, error: null, offline: false });
});

describe('reports', () => {
  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<ReportsScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('loading, then labour hours by worker this month', async () => {
    const r = await render(<ReportsScreen />);
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    expect(mockReport.args).toEqual(['worker', 'month']);
    mockReport.report = {
      groupBy: 'worker',
      totals: { labourHours: 12.5, lineCount: 3, entryCount: 2 },
      groups: [
        { key: 'w1', label: 'Ramesh', labourHours: 8, lineCount: 2, entryCount: 1 },
        { key: 'w2', label: 'Sita', labourHours: 4.5, lineCount: 1, entryCount: 1 },
      ],
    };
    await r.rerender(<ReportsScreen />);
    expect(screen.getByTestId('labour-total')).toHaveTextContent('12.5 h · 2 entries');
    expect(screen.getByText('Ramesh')).toBeOnTheScreen();
    expect(screen.getByText('8 h')).toBeOnTheScreen();
  });

  test('switching period and grouping reloads', async () => {
    const user = userEvent.setup();
    await render(<ReportsScreen />);
    await user.press(screen.getByRole('button', { name: 'This year' }));
    // (the bottom bar has a Field tab too: the chip comes first)
    await user.press(screen.getAllByRole('button', { name: 'Field' })[0]);
    expect(screen.getAllByRole('button', { name: 'Field' })[0]).toBeSelected();
    expect(mockReport.args).toEqual(['zone', 'year']);
  });

  test('empty period', async () => {
    mockReport.report = { groupBy: 'worker', totals: { labourHours: 0, lineCount: 0, entryCount: 0 }, groups: [] };
    await render(<ReportsScreen />);
    expect(screen.getByText('No work recorded in this period.')).toBeOnTheScreen();
  });

  test('an error offers to try again', async () => {
    mockReport.error = 'No internet connection';
    await render(<ReportsScreen />);
    expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReport.refresh).toHaveBeenCalled();
  });

  test('Back goes to the More tab', async () => {
    const user = userEvent.setup();
    await render(<ReportsScreen />);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/more');
  });
  test("an Admin's Hours is a bottom tab: lit, and no Back", async () => {
    ownerState.farm = { ...ownerFarm, role: 'office' };
    await render(<ReportsScreen />);
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeOnTheScreen();
    expect(screen.getByTestId('tab-hours')).toBeOnTheScreen();
  });

});

test('offline: a grey line, no endless Loading; tap to try now', async () => {
  Object.assign(mockReport, { offline: true });
  await render(<ReportsScreen />);
  expect(screen.getByText('Offline · will load when there is signal')).toBeOnTheScreen();
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockReport.refresh).toHaveBeenCalled();
});
