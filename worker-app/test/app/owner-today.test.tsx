import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import OwnerHomeScreen, { LATEST_SALES, PHOTOS_SHOWN, SOLD_CROPS_SHOWN } from '../../src/app/owner';
import MoreScreen from '../../src/app/more';
import TeamRedirect from '../../src/app/team';
import { api, ApiError } from '../../src/lib/api';
import { todayISO } from '../../src/lib/draft';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base, planting, sale, tree } from '../lib/records/fixtures';

jest.mock('../../src/lib/useWorkTeller', () => ({ useWorkTeller: () => null }));
jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
const mockToday: { value: { harvestKg: number; hours: number | null; day?: unknown; photos?: unknown[]; tasks?: unknown; plantings?: unknown } | null } = { value: null };
jest.mock('../../src/lib/useToday', () => ({ useToday: () => mockToday.value }));
const mockOwnerWaiting = { value: 0, refused: 0, dropRefused: jest.fn(async () => undefined) };
jest.mock('../../src/lib/ownerOutbox', () => ({
  useOwnerWaiting: () => ({
    waiting: mockOwnerWaiting.value, refused: mockOwnerWaiting.refused, reason: 'Unknown crop', dropRefused: mockOwnerWaiting.dropRefused,
  }),
}));

const today = `${todayISO()}T00:00:00.000Z`;

/** Paper's tab bar ignores taps until it has been laid out once (as on a phone). */
export async function showTabs() {
  await act(() => fireEvent(screen.getByTestId('owner-tabs'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 80 } } }));
}

beforeEach(async () => {
  await AsyncStorage.clear(); // a closed Needs attention stays closed on the phone
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.name = 'Gagan Mani';
  mockToday.value = null;
  mockOwnerWaiting.value = 0;
  mockOwnerWaiting.refused = 0;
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
  test('latest photos: one row from Today\'s answer, with See all', async () => {
    const r = await render(<OwnerHomeScreen />);
    expect(screen.queryByTestId('latest-photos')).toBeNull();
    mockToday.value = { harvestKg: 0, hours: 0, photos: Array.from({ length: 8 }, (_, k) => ({ id: `work:${k}`, url: `https://p/${k}.jpg` })) };
    await r.rerender(<OwnerHomeScreen />);
    expect(screen.getByTestId('latest-photos')).toBeOnTheScreen();
    expect(screen.getAllByLabelText(new RegExp(`^Farm photo \\d+ of ${PHOTOS_SHOWN}, open$`))).toHaveLength(PHOTOS_SHOWN);
    await userEvent.press(screen.getByText('See all'));
    expect(router.push).toHaveBeenLastCalledWith('/photos');
  });

  test('planting checks from Today\'s answer show as their own card', async () => {
    mockToday.value = { harvestKg: 0, hours: 0, plantings: { unlogged: [{ crop: { id: '8', name: 'Ridge Gourd', localName: null }, lastHarvest: '2026-12-04' }], check: [] } };
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('planting-checks')).toBeOnTheScreen();
    expect(screen.getByText('Ridge Gourd')).toBeOnTheScreen();
  });

  test('one owner entry waiting for signal', async () => {
    mockOwnerWaiting.value = 1;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('1 work or harvest entry waiting for signal')).toBeOnTheScreen();
  });

  test('entries the server refused after the form closed: say why, tap to remove', async () => {
    mockOwnerWaiting.refused = 1;
    await render(<OwnerHomeScreen />);
    await userEvent.press(screen.getByText('1 work or harvest entry was not accepted (Unknown crop). Tap to remove and add again.'));
    expect(mockOwnerWaiting.dropRefused).toHaveBeenCalled();
    mockOwnerWaiting.refused = 2;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText(/2 work or harvest entries were not accepted/)).toBeOnTheScreen();
  });

  const day = (over = {}) => ({
    date: todayISO(),
    hours: 14,
    kg: 4.5,
    people: [
      { key: 'by:w1', name: 'Ramesh', hours: 6, kg: 4.5 },
      { key: 'by:w2', name: 'Sita', hours: 8, kg: 0 },
      { key: 'by:w3', name: 'A', hours: 0, kg: 0 },
      { key: 'by:w4', name: 'B', hours: 0, kg: 0 },
      { key: 'by:w5', name: 'C', hours: 0, kg: 0 },
      { key: 'by:w6', name: 'D', hours: 0, kg: 0 },
    ],
    ...over,
  });

  test('who worked today: totals, each person, who has no entry yet; tap for the work log', async () => {
    mockToday.value = { harvestKg: 42, hours: 18.5, day: day() };
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('Today on the farm')).toBeOnTheScreen();
    expect(screen.getByText('14 h · 4.5 kg · ₹240')).toBeOnTheScreen();
    expect(screen.getByText('6 h · 4.5 kg')).toBeOnTheScreen();
    expect(screen.getByText('8 h')).toBeOnTheScreen();
    expect(screen.getByText('+1 more')).toBeOnTheScreen();
    expect(screen.queryByText(/No entry yet/)).not.toBeOnTheScreen();
    await user.press(screen.getByTestId('today-work'));
    expect(router.push).toHaveBeenLastCalledWith('/work');
  });

  test("what was sold today shows on Today on the farm, from the phone's copy", async () => {
    recordsState.data = base({
      sales: [
        sale({ id: '1', saleDate: today, amountInr: 300 }),
        sale({ id: '2', saleDate: today, amountInr: 200, crop: { id: '2', name: 'Brinjal', localName: null } }),
        sale({ id: '3', saleDate: today, amountInr: 100, crop: { id: '3', name: 'Garlic', localName: null } }),
        sale({ id: '4', saleDate: today, amountInr: 50, crop: { id: '4', name: 'Guava', localName: null } }),
        sale({ id: '5', saleDate: '2026-11-30T00:00:00.000Z', amountInr: 999, crop: { id: '5', name: 'Old', localName: null } }),
      ],
    });
    mockToday.value = { harvestKg: 0, hours: 0, day: day({ hours: 0, kg: 0, people: [] }) };
    await render(<OwnerHomeScreen />);
    const sold = within(screen.getByTestId('today-sold'));
    expect(SOLD_CROPS_SHOWN).toBe(3);
    expect(sold.getByText('Sold Okra, Brinjal, Garlic +1 more')).toBeOnTheScreen();
    expect(sold.getByText('₹650')).toBeOnTheScreen();
    // Sales count as something happening today: no "No work recorded yet".
    expect(screen.queryByText(/^No work recorded yet today/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Today on the farm: 0 people, ₹650' })).toBeOnTheScreen();
  });

  test('who worked today: nothing yet', async () => {
    recordsState.data = base({ sales: [] });
    mockToday.value = { harvestKg: 0, hours: 0, day: day({ hours: 0, kg: 0, people: [] }) };
    await render(<OwnerHomeScreen />);
    expect(screen.getByText(/^No work recorded yet today/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Today on the farm: 0 people, nothing yet' })).toBeOnTheScreen();
  });

  test("harvest today comes from Today's answer, this month under it", async () => {
    mockToday.value = { harvestKg: 42, hours: 18.5, day: day() };
    await render(<OwnerHomeScreen />);
    expect(screen.getByRole('button', { name: 'Harvest today: 4.5 kg, 42 kg this month' })).toBeOnTheScreen();
    // Today first: no 7-day chart (Gagan: "you say today but show the week").
    expect(screen.queryByTestId('week-trend')).toBeNull();
  });

  test('scrolling shrinks "+ Add" to a round button; back at the top it has its label again', async () => {
    await render(<OwnerHomeScreen />);
    const scroll = screen.getByTestId('owner-scroll');
    expect(screen.getByText('Add')).toBeOnTheScreen();
    await act(() => fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 200 } } }));
    expect(screen.queryByText('Add')).not.toBeOnTheScreen();
    await act(() => fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { y: 0 } } }));
    expect(screen.getByText('Add')).toBeOnTheScreen();
  });

  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test("greets the owner with today's tiles (this month under each); harvest fills in when loaded", async () => {
    const user = userEvent.setup();
    const r = await render(<OwnerHomeScreen />);
    expect(screen.getByText('Hello, Gagan')).toBeOnTheScreen();
    // An Owner has no role chip (it shows on More, under their name).
    expect(screen.queryByTestId('mode-badge')).toBeNull();
    expect(screen.getByTestId('today-line')).toHaveTextContent(/Kovana Natural Farm/);
    expect(screen.getByRole('button', { name: 'Sales today: ₹240, ₹240 this month' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Harvest today: —, — this month' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Growing: 1, planting' })).toBeOnTheScreen();
    mockToday.value = { harvestKg: 42, hours: 18.5 };
    await r.rerender(<OwnerHomeScreen />);
    expect(screen.getByRole('button', { name: 'Harvest today: —, 42 kg this month' })).toBeOnTheScreen();
    // No hours on Today (Gagan: not that important yet).
    expect(screen.queryByTestId('stat-hours')).toBeNull();
    await user.press(screen.getByTestId('stat-harvest'));
    expect(router.push).toHaveBeenLastCalledWith('/harvests');
    await user.press(screen.getByTestId('stat-growing'));
    expect(router.push).toHaveBeenLastCalledWith('/plantings');
    // The latest sales: tapping one opens that sale.
    expect(screen.getByTestId('latest-sales')).toBeOnTheScreen();
    await user.press(screen.getAllByRole('button', { name: /^Open sale / })[0]);
    expect(router.push).toHaveBeenLastCalledWith(expect.stringMatching(/^\/sales\?sale=/));
    // Nothing to say when nothing needs attention.
    expect(screen.queryByTestId('needs-attention')).toBeNull();
    await user.press(screen.getByTestId('sync-dot'));
    expect(recordsState.refresh).toHaveBeenCalled();
    // The sales tile opens Sales.
    router.push.mockClear();
    await user.press(screen.getByTestId('stat-sales'));
    expect(router.push).toHaveBeenLastCalledWith('/sales');
  });

  test('latest sales: the newest few, a buyer-less one as Walk-in, none when there are no sales', async () => {
    recordsState.data = base({
      sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, crop: null, customer: null }), sale({ id: '7' }), sale({ id: '8' })],
    });
    const r = await render(<OwnerHomeScreen />);
    expect(screen.getAllByRole('button', { name: /^Open sale / })).toHaveLength(LATEST_SALES);
    expect(screen.getByText('Other goods · Walk-in')).toBeOnTheScreen();
    recordsState.data = base({ sales: [] });
    await r.rerender(<OwnerHomeScreen />);
    expect(screen.queryByTestId('latest-sales')).toBeNull();
  });

  test('a Manager sees the role chip', async () => {
    ownerState.farm = managerFarm;
    await render(<OwnerHomeScreen />);
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager');
  });

  test('needs attention: unwell trees, checks due, changes waiting or refused', async () => {
    const user = userEvent.setup();
    recordsState.data = base({
      sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, crop: null, customer: null })],
      plantings: [planting(), planting({ id: '4' }), planting({ id: '5', status: 'FINISHED' })],
      trees: [tree({ health: 'UNHEALTHY', lastCheckDate: null }), tree({ id: '8', health: 'UNHEALTHY', lastCheckDate: null })],
    });
    Object.assign(recordsState, { waiting: 1, ops: [{ stuck: true }, { stuck: true }] });
    mockOwnerWaiting.value = 2;
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('2 work or harvest entries waiting for signal')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Growing: 2, plantings' })).toBeOnTheScreen();
    expect(screen.getByText('2 changes were not accepted')).toBeOnTheScreen();
    expect(screen.getByText('1 change waiting for signal')).toBeOnTheScreen();
    expect(screen.getByText('2 trees marked unwell')).toBeOnTheScreen();
    expect(screen.getByText('2 trees due for a check')).toBeOnTheScreen();
    expect(screen.getByTestId('attention-waiting')).toBeDisabled();
    await user.press(screen.getByTestId('attention-unwell'));
    expect(router.push).toHaveBeenLastCalledWith('/trees');
    // Trees due go straight to the trees waiting for a check.
    await user.press(screen.getByTestId('attention-due'));
    expect(router.push).toHaveBeenLastCalledWith('/trees?due=1');
    // Today's sales, from the copy on the phone.
    expect(screen.getByRole('button', { name: 'Sales today: ₹480, ₹480 this month' })).toBeOnTheScreen();
    await user.press(screen.getByTestId('stat-sales'));
    expect(router.push).toHaveBeenLastCalledWith('/sales');
  });

  test('the X hides Needs attention until something new needs attention', async () => {
    const user = userEvent.setup();
    const t = (id: string) => tree({ id, health: 'HEALTHY', lastCheckDate: null });
    recordsState.data = base({ trees: [t('1'), t('2'), t('3')] });
    const view = await render(<OwnerHomeScreen />);
    expect(await screen.findByText('3 trees due for a check')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('Hide Needs attention'));
    expect(screen.queryByTestId('needs-attention')).toBeNull();
    // Stays closed after a reload, and with fewer trees due.
    await view.unmount();
    await render(<OwnerHomeScreen />);
    await act(async () => undefined);
    expect(screen.queryByTestId('needs-attention')).toBeNull();
    recordsState.data = base({ trees: [t('1'), t('2')] });
    await screen.rerender(<OwnerHomeScreen />);
    await act(async () => undefined);
    expect(screen.queryByTestId('needs-attention')).toBeNull();
    // Back to 3 after dropping to 2: that's new, so it shows again.
    recordsState.data = base({ trees: [t('1'), t('2'), t('3')] });
    await screen.rerender(<OwnerHomeScreen />);
    expect(await screen.findByText('3 trees due for a check')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('Hide Needs attention'));
    // A new kind of item shows it again too.
    Object.assign(recordsState, { waiting: 1 });
    await screen.rerender(<OwnerHomeScreen />);
    expect(screen.getByText('1 change waiting for signal')).toBeOnTheScreen();
    // With nothing to show, nothing is shown.
    Object.assign(recordsState, { waiting: 0 });
    recordsState.data = base({ trees: [] });
    await screen.rerender(<OwnerHomeScreen />);
    expect(screen.queryByTestId('needs-attention')).toBeNull();
  });

  test('one of each: singular wording', async () => {
    recordsState.data = base({ sales: [], trees: [tree({ health: 'UNHEALTHY', lastCheckDate: null })] });
    Object.assign(recordsState, { waiting: 2, ops: [{ stuck: true }] });
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('1 change was not accepted')).toBeOnTheScreen();
    expect(screen.getByText('2 changes waiting for signal')).toBeOnTheScreen();
    expect(screen.getByText('1 tree marked unwell')).toBeOnTheScreen();
    expect(screen.getByText('1 tree due for a check')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sales today: ₹0, ₹0 this month' })).toBeOnTheScreen();
  });

  test('with no name saved, the title is just Today', async () => {
    ownerState.name = null;
    await render(<OwnerHomeScreen />);
    expect(screen.getAllByText('Today').length).toBeGreaterThan(1); // title and tab
  });

  test('an Admin (office) has no Today: opens their Workers tab', async () => {
    ownerState.farm = { ...managerFarm, role: 'office' };
    await render(<OwnerHomeScreen />);
    expect(screen.getByText('redirect:/workers')).toBeOnTheScreen();
  });

  test('"+ Add" opens one sheet of everything this person may add, in groups', async () => {
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    expect(screen.queryByTestId('add-sheet')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('What do you want to add?')).toBeOnTheScreen();
    for (const title of ['Every day', 'Money', 'Plants & trees']) expect(within(screen.getByTestId('add-sheet')).getByText(title)).toBeOnTheScreen();
    for (const name of ['Work', 'Harvest', 'Photo update', 'Sale', 'Expense', 'Planting', 'Tree check', 'Tag a tree']) {
      expect(within(screen.getByTestId('add-sheet')).getByRole('button', { name })).toBeOnTheScreen();
    }
    await user.press(within(screen.getByTestId('add-sheet')).getByRole('button', { name: 'Sale' }));
    expect(router.push).toHaveBeenLastCalledWith('/sales?add=1');
    expect(screen.queryByTestId('add-sheet')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Add' }));
    await user.press(screen.getByTestId('add-harvest'));
    expect(router.push).toHaveBeenLastCalledWith('/owner-add-harvest');
    await user.press(screen.getByRole('button', { name: 'Add' }));
    await user.press(screen.getByTestId('add-tag-tree'));
    expect(router.push).toHaveBeenLastCalledWith('/trees?add=1');
    // The shade and the close button shut it without going anywhere.
    const pushes = router.push.mock.calls.length;
    await user.press(screen.getByRole('button', { name: 'Add' }));
    await user.press(screen.getByTestId('add-menu-shade'));
    expect(screen.queryByTestId('add-sheet')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Add' }));
    await user.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('add-sheet')).toBeNull();
    expect(router.push.mock.calls.length).toBe(pushes);
  });

  test('"+ Add" is not shown to someone who can add nothing', async () => {
    ownerState.farm = { ...managerFarm, role: 'viewer' };
    await render(<OwnerHomeScreen />);
    expect(screen.queryByTestId('add-menu')).toBeNull();
  });

  test('bottom tabs go to each part; the current tab stays put', async () => {
    const user = userEvent.setup();
    await render(<OwnerHomeScreen />);
    await showTabs();
    await user.press(screen.getByTestId('tab-today'));
    expect(router.replace).not.toHaveBeenCalled();
    await user.press(screen.getByTestId('tab-harvest'));
    expect(router.replace).toHaveBeenLastCalledWith('/harvests');
    await user.press(screen.getByTestId('tab-field'));
    expect(router.replace).toHaveBeenLastCalledWith('/work');
    await user.press(screen.getByTestId('tab-sales'));
    expect(router.replace).toHaveBeenLastCalledWith('/sales');
    await user.press(screen.getByTestId('tab-menu'));
    expect(router.replace).toHaveBeenLastCalledWith('/more');
  });
});

describe('More tab', () => {
  test('the old Team address goes to More', async () => {
    await render(<TeamRedirect />);
    expect(screen.getByText('redirect:/more')).toBeOnTheScreen();
  });

  test('signed out: back to the start screen', async () => {
    ownerState.farm = null;
    await render(<MoreScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('who is signed in, Reports, Lists, Farm setup, and Sign out', async () => {
    const user = userEvent.setup();
    await render(<MoreScreen />);
    expect(screen.getByText('Gagan Mani')).toBeOnTheScreen();
    expect(screen.getByText('Owner · Kovana Natural Farm')).toBeOnTheScreen();
    expect(screen.getByText('Farm setup')).toBeOnTheScreen();
    expect(screen.getByText('Lists')).toBeOnTheScreen();
    // Adding lives in "+ Add", never in More.
    expect(screen.queryByTestId('open-tag-tree')).toBeNull();
    expect(screen.getByText('Buyers')).toBeOnTheScreen();
    await user.press(screen.getByTestId('open-crops'));
    expect(router.push).toHaveBeenLastCalledWith('/crops');
    await user.press(screen.getByTestId('open-customers'));
    expect(router.push).toHaveBeenLastCalledWith('/customers');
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

  test('Delete my account: asks first, can cancel, then deletes and signs out', async () => {
    const user = userEvent.setup();
    const del = jest.spyOn(api, 'deleteAccount').mockResolvedValue(undefined);
    await render(<MoreScreen />);
    await user.press(screen.getByRole('link', { name: 'Delete my account' }));
    expect(screen.getByText(/This deletes your sign-in and your access to Kovana Natural Farm/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/This deletes your sign-in/)).toBeNull();
    expect(del).not.toHaveBeenCalled();
    await user.press(screen.getByRole('link', { name: 'Delete my account' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    expect(del).toHaveBeenCalledWith('gtok');
    expect(ownerState.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
    del.mockRestore();
  });

  test('Delete my account refused (only Owner): shows why and stays signed in', async () => {
    const user = userEvent.setup();
    const del = jest
      .spyOn(api, 'deleteAccount')
      .mockRejectedValueOnce(new ApiError('You are the only Owner of Kovana Natural Farm.', 409))
      .mockRejectedValueOnce('odd');
    await render(<MoreScreen />);
    await user.press(screen.getByRole('link', { name: 'Delete my account' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    expect(await screen.findByText('You are the only Owner of Kovana Natural Farm.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    expect(await screen.findByText('Something went wrong')).toBeOnTheScreen();
    expect(ownerState.signOut).not.toHaveBeenCalled();
    del.mockRestore();
  });

  test('an Admin: just the person and Sign out (Workers and Hours are bottom tabs)', async () => {
    ownerState.farm = { ...managerFarm, role: 'office' };
    ownerState.name = null;
    await render(<MoreScreen />);
    expect(screen.getByText('Signed in')).toBeOnTheScreen();
    expect(screen.getByText('Admin · Kovana Natural Farm')).toBeOnTheScreen();
    expect(screen.queryByTestId('open-workers')).toBeNull();
    expect(screen.queryByTestId('open-reports')).toBeNull();
    expect(screen.getByTestId('tab-workers')).toBeOnTheScreen();
  });
});
