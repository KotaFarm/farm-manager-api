import { render, screen, userEvent } from '@testing-library/react-native';
import OwnerHomeScreen from '../../src/app/owner';
import ReportsScreen from '../../src/app/reports';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { LabourReport } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockReport: { report: LabourReport | null; error: string | null; refresh: jest.Mock; args: unknown[] } = {
  report: null,
  error: null,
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
  Object.assign(mockReport, { report: null, error: null });
});

describe('owner home', () => {
  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('greets the owner and opens Workers, Harvests and Reports', async () => {
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('Welcome, Gagan')).toBeOnTheScreen();
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Owner mode · मालिक');
    await user.press(screen.getByTestId('open-workers'));
    expect(router.push).toHaveBeenCalledWith('/workers');
    await user.press(screen.getByTestId('open-harvests'));
    expect(router.push).toHaveBeenCalledWith('/harvests');
    await user.press(screen.getByTestId('open-reports'));
    expect(router.push).toHaveBeenCalledWith('/reports');
    await user.press(screen.getByTestId('open-people'));
    expect(router.push).toHaveBeenCalledWith('/people');
    await user.press(screen.getByTestId('open-sales'));
    expect(router.push).toHaveBeenCalledWith('/sales');
    await user.press(screen.getByTestId('open-plantings'));
    expect(router.push).toHaveBeenCalledWith('/plantings');
    await user.press(screen.getByTestId('open-trees'));
    expect(router.push).toHaveBeenCalledWith('/trees');
  });

  test('Sales, Plantings and Trees tiles follow permissions', async () => {
    ownerState.farm = { ...managerFarm, permissions: ['setup.manage'] }; // trees only
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('open-trees')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-sales')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('open-plantings')).not.toBeOnTheScreen();
    ownerState.farm = { ...managerFarm, permissions: [] };
    await render(<OwnerHomeScreen />);
    expect(screen.queryByTestId('open-trees')).not.toBeOnTheScreen();
  });

  test('shows only the tiles a person may use', async () => {
    ownerState.farm = managerFarm; // Manager preset: everything but People
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('open-harvests')).toBeOnTheScreen();
    expect(screen.getByTestId('open-reports')).toBeOnTheScreen();
    expect(screen.getByTestId('open-workers')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-people')).not.toBeOnTheScreen();
    ownerState.farm = { ...managerFarm, permissions: ['reports'] }; // harvest totals only through reports
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('open-harvests')).toBeOnTheScreen();
    ownerState.farm = { ...managerFarm, permissions: [] };
    await render(<OwnerHomeScreen />);
    expect(screen.queryByTestId('open-reports')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('open-harvests')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('open-workers')).not.toBeOnTheScreen();
  });

  test('managers see manager mode; no Google name still says welcome', async () => {
    ownerState.farm = { ...ownerFarm, role: 'supervisor' };
    ownerState.name = null;
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager mode · मैनेजर');
    expect(screen.getByText('Welcome')).toBeOnTheScreen();
  });

  test('signs out and goes back to the start screen', async () => {
    await render(<OwnerHomeScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Sign out' }));
    expect(ownerState.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
  });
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
    await user.press(screen.getByRole('button', { name: 'Field' }));
    expect(screen.getByRole('button', { name: 'Field' })).toBeSelected();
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

  test('Back goes to the owner home', async () => {
    const user = userEvent.setup();
    await render(<ReportsScreen />);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/owner');
  });
});
