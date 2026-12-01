import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import OwnerHomeScreen from '../../src/app/owner';
import TeamScreen from '../../src/app/team';
import { todayISO } from '../../src/lib/draft';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base, planting, sale, tree } from '../lib/records/fixtures';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
const mockToday: { value: { harvestKg: number; hours: number } | null } = { value: null };
jest.mock('../../src/lib/useToday', () => ({ useToday: () => mockToday.value }));

const today = `${todayISO()}T00:00:00.000Z`;

/** Paper's tab bar ignores taps until it has been laid out once (as on a phone). */
export async function showTabs() {
  await act(() => fireEvent(screen.getByTestId('owner-tabs'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 80 } } }));
}

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.name = 'Gagan Mani';
  mockToday.value = null;
  Object.assign(recordsState, {
    ready: true,
    ops: [],
    waiting: 0,
    online: true,
    syncing: false,
    syncedAt: null,
    data: base({ sales: [sale({ saleDate: today })] }),
  });
});

describe('Today tab', () => {
  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test("greets the owner with this month's numbers; harvest and hours fill in when loaded", async () => {
    const user = userEvent.setup();
    const r = await render(<OwnerHomeScreen />);
    expect(screen.getByText('Hello, Gagan')).toBeOnTheScreen();
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Owner');
    expect(screen.getByTestId('today-line')).toHaveTextContent(/Kovana Natural Farm/);
    expect(screen.getByRole('button', { name: 'Sales this month: ₹240' })).toBeOnTheScreen();
    expect(screen.getByText('1 sale')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Harvest this month: —' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Growing: 1' })).toBeOnTheScreen();
    expect(screen.getByText('planting')).toBeOnTheScreen();
    mockToday.value = { harvestKg: 42, hours: 18.5 };
    await r.rerender(<OwnerHomeScreen />);
    expect(screen.getByRole('button', { name: 'Harvest this month: 42 kg' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Hours worked: 18.5 h' })).toBeOnTheScreen();
    await user.press(screen.getByTestId('stat-hours'));
    expect(router.push).toHaveBeenLastCalledWith('/reports');
    await user.press(screen.getByTestId('stat-sales'));
    expect(router.push).toHaveBeenLastCalledWith('/sales');
    // Latest sales, newest first.
    expect(screen.getByText('Okra · Ravi')).toBeOnTheScreen();
    expect(screen.getByTestId('all-good')).toBeOnTheScreen();
    await user.press(screen.getByTestId('sync-dot'));
    expect(recordsState.refresh).toHaveBeenCalled();    // The 7-day sales trend opens Sales.
    expect(screen.getByTestId('week-trend')).toBeOnTheScreen();
    router.push.mockClear();
    await user.press(screen.getByTestId('week-trend'));
    expect(router.push).toHaveBeenLastCalledWith('/sales');
  });

  test('needs attention: unwell trees, checks due, changes waiting or refused', async () => {
    const user = userEvent.setup();
    recordsState.data = base({
      sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, crop: null, customer: null })],
      plantings: [planting(), planting({ id: '4' }), planting({ id: '5', status: 'FINISHED' })],
      trees: [tree({ health: 'UNHEALTHY', lastCheckDate: null }), tree({ id: '8', health: 'UNHEALTHY', lastCheckDate: null })],
    });
    Object.assign(recordsState, { waiting: 1, ops: [{ stuck: true }, { stuck: true }] });
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('2 sales')).toBeOnTheScreen();
    expect(screen.getByText('plantings')).toBeOnTheScreen();
    expect(screen.getByText('Other goods · Walk-in')).toBeOnTheScreen();
    expect(screen.getByText('2 changes were not accepted')).toBeOnTheScreen();
    expect(screen.getByText('1 change waiting for signal')).toBeOnTheScreen();
    expect(screen.getByText('2 trees marked unwell')).toBeOnTheScreen();
    expect(screen.getByText('2 trees due for a check')).toBeOnTheScreen();
    expect(screen.getByTestId('attention-waiting')).toBeDisabled();
    await user.press(screen.getByTestId('attention-unwell'));
    expect(router.push).toHaveBeenLastCalledWith('/trees');
  });

  test('one of each: singular wording', async () => {
    recordsState.data = base({ sales: [], trees: [tree({ health: 'UNHEALTHY', lastCheckDate: null })] });
    Object.assign(recordsState, { waiting: 2, ops: [{ stuck: true }] });
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('0 sales')).toBeOnTheScreen();
    expect(screen.getByText('1 change was not accepted')).toBeOnTheScreen();
    expect(screen.getByText('2 changes waiting for signal')).toBeOnTheScreen();
    expect(screen.getByText('1 tree marked unwell')).toBeOnTheScreen();
    expect(screen.getByText('1 tree due for a check')).toBeOnTheScreen();
    expect(screen.queryByText('Latest sales')).toBeNull();
  });

  test('a Manager with no access: no numbers, no + button, only Today and Team tabs', async () => {
    ownerState.farm = { ...managerFarm, permissions: [] };
    ownerState.name = null;
    recordsState.data = base({ trees: [tree({ health: 'UNHEALTHY' })] });
    await render(<OwnerHomeScreen />);
    expect(screen.getAllByText('Today').length).toBeGreaterThan(1); // title and tab
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager');
    expect(screen.queryByTestId('stat-sales')).toBeNull();
    expect(screen.queryByTestId('attention-unwell')).toBeNull();
    expect(screen.getByTestId('all-good')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-menu')).toBeNull();
    expect(screen.getByTestId('tab-today')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-team')).toBeOnTheScreen();
    expect(screen.queryByTestId('tab-field')).toBeNull();
    expect(screen.queryByTestId('tab-sales')).toBeNull();
  });

  test('"+ Add" opens a short menu of what this person may add', async () => {
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('button', { name: 'New sale' })).toBeOnTheScreen();
    await user.press(screen.getByText('New sale', { includeHiddenElements: true }));
    expect(router.push).toHaveBeenLastCalledWith('/sales?add=1');
    await user.press(screen.getByRole('button', { name: 'Add' }));
    await user.press(screen.getByText('Harvest', { includeHiddenElements: true }));
    expect(router.push).toHaveBeenLastCalledWith('/owner-add-harvest');
  });

  test('bottom tabs go to each part; the current tab stays put', async () => {
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    await showTabs();
    await user.press(screen.getByTestId('tab-today'));
    expect(router.replace).not.toHaveBeenCalled();
    await user.press(screen.getByTestId('tab-field'));
    expect(router.replace).toHaveBeenLastCalledWith('/harvests');
    await user.press(screen.getByTestId('tab-sales'));
    expect(router.replace).toHaveBeenLastCalledWith('/sales');
    await user.press(screen.getByTestId('tab-team'));
    expect(router.replace).toHaveBeenLastCalledWith('/team');
  });
});

describe('Team tab', () => {
  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<TeamScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('who is signed in, the screens they may use, and Sign out', async () => {
    const user = userEvent.setup();
    await render(<TeamScreen />);
    expect(screen.getByText('Gagan Mani')).toBeOnTheScreen();
    expect(screen.getByText('Owner · Kovana Natural Farm')).toBeOnTheScreen();
    await user.press(screen.getByTestId('open-workers'));
    expect(router.push).toHaveBeenLastCalledWith('/workers');
    await user.press(screen.getByTestId('open-reports'));
    expect(router.push).toHaveBeenLastCalledWith('/reports');
    await user.press(screen.getByTestId('open-people'));
    expect(router.push).toHaveBeenLastCalledWith('/people');
    await user.press(screen.getByRole('button', { name: 'Sign out' }));
    expect(ownerState.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  test('nothing ticked: just the person and Sign out', async () => {
    ownerState.farm = { ...managerFarm, permissions: [] };
    ownerState.name = null;
    await render(<TeamScreen />);
    expect(screen.getByText('Signed in')).toBeOnTheScreen();
    expect(screen.getByText('Manager · Kovana Natural Farm')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-workers')).toBeNull();
  });
});
