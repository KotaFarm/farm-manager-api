import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { loadCropPicks } from '../../src/lib/cropSuggest';
import HarvestsScreen from '../../src/app/harvests';
import OwnerAddHarvestScreen from '../../src/app/owner-add-harvest';
import { pickPhoto } from '../../src/lib/device';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { Crop, HarvestReport, HarvestView } from '../../src/lib/types';
import { todayISO } from '../../src/lib/draft';
import { formatDate, shiftDate } from '../../src/lib/records/format';
import { pinToday } from '../mocks/clock';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ newClientId: () => 'c', pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});

const mockData: {
  report: HarvestReport | null;
  recent: HarvestView[] | null;
  crops: Crop[] | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  add: jest.Mock;
  fix: jest.Mock;
  remove: jest.Mock;
} = { report: null, recent: null, crops: null, error: null, offline: false, refresh: jest.fn(), add: jest.fn(), fix: jest.fn(), remove: jest.fn() };
const mockUseHarvests = jest.fn((..._args: unknown[]) => mockData);
jest.mock('../../src/lib/useHarvests', () => ({ useHarvests: (...args: unknown[]) => mockUseHarvests(...args) }));
const mockInsights: Record<string, string> = {};
const mockReader: { fn: jest.Mock | null } = { fn: null };
jest.mock('../../src/lib/useHarvestPhotoReader', () => ({ useHarvestPhotoReader: () => mockReader.fn }));
jest.mock('../../src/lib/useCropInsights', () => ({ useCropInsights: () => mockInsights }));

const okra: HarvestView = {
  id: '1', harvestDate: '2026-11-29T00:00:00.000Z', crop: { id: '17', name: 'Okra', localName: 'भिंडी' }, weightKg: 3,
  quality: 'HIGH', notes: 'Tender', clientId: null, enteredByLabel: 'Ramesh', photos: [{ url: 'https://s/1.jpg' }],
};
const guava: HarvestView = { ...okra, id: '2', crop: { id: '15', name: 'Guava', localName: null }, quality: null, notes: null, photos: [] };

beforeEach(async () => {
  mockReader.fn = null;
  await AsyncStorage.clear();
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { report: null, recent: null, crops: null, error: null, offline: false });
});

describe('Harvests screen', () => {
  test('waits for the saved sign-in before deciding', async () => {
    ownerState.ready = false;
    await render(<HarvestsScreen />);
    expect(screen.queryByText('redirect:/')).not.toBeOnTheScreen();
    ownerState.ready = true;
  });

  test('needs an owner sign-in', async () => {
    ownerState.farm = null;
    await render(<HarvestsScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('loading, then totals by crop and recent harvests', async () => {
    pinToday();
    const { rerender } = await render(<HarvestsScreen />);
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    expect(mockData.refresh).toHaveBeenCalled();
    expect(mockUseHarvests).toHaveBeenLastCalledWith('month', false);
    Object.assign(mockData, {
      report: { groupBy: 'crop', totals: { weightKg: 4.5, count: 3 }, groups: [{ key: 'crop:17', label: 'Okra', weightKg: 3, count: 2 }] },
      recent: [okra, guava],
    });
    await rerender(<HarvestsScreen />);
    expect(screen.getByTestId('harvest-total')).toHaveTextContent('4.5 kg');
    expect(screen.getByText('3 harvests')).toBeOnTheScreen();
    expect(screen.getByText('×2')).toBeOnTheScreen();
    expect(screen.getByText('29 Nov')).toBeOnTheScreen();
    // A crop in the total card opens its best months; so does the link under it.
    await userEvent.setup().press(screen.getByRole('button', { name: 'Okra: best months' }));
    expect(router.push).toHaveBeenLastCalledWith('/harvest-months?crop=17');
    await userEvent.setup().press(screen.getByRole('link', { name: 'Best months by crop' }));
    expect(router.push).toHaveBeenLastCalledWith('/harvest-months');
    expect(screen.getByText('Grade: High · By Ramesh · 1 photo · Tender')).toBeOnTheScreen();
    // Three crops in the card; the rest are one tap away.
    Object.assign(mockData, {
      report: {
        groupBy: 'crop',
        totals: { weightKg: 91.74, count: 9 },
        groups: ['A', 'B', 'C', 'D', 'E'].map((l, i) => ({ key: `crop:${i}`, label: l, weightKg: 10 - i, count: 1 })),
      },
    });
    await rerender(<HarvestsScreen />);
    expect(screen.getByTestId('harvest-total')).toHaveTextContent('91.7 kg');
    expect(screen.queryByText('D')).toBeNull();
    expect(screen.getByRole('link', { name: '2 more crops · Best months by crop' })).toBeOnTheScreen();
    Object.assign(mockData, { report: { ...mockData.report!, groups: mockData.report!.groups.slice(0, 4) } });
    await rerender(<HarvestsScreen />);
    expect(screen.getByRole('link', { name: '1 more crop · Best months by crop' })).toBeOnTheScreen();
    // A Viewer taps one for its details in the sheet (no editing); pull to refresh.
    ownerState.farm = { ...ownerFarm, role: 'viewer' };
    await rerender(<HarvestsScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Okra' }));
    expect(screen.getByText('Okra · 3 kg')).toBeOnTheScreen();
    // The crop's line from the farm review shows when there is one.
    expect(screen.queryByText('Farm review')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Photo')).toBeOnTheScreen();
    expect(screen.getByText('Tender')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Close form' }));
    expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen();
    mockInsights['15'] = 'Best month Nov · ₹60/kg';
    await userEvent.setup().press(screen.getByRole('button', { name: 'Guava' }));
    expect(screen.getByText('Farm review')).toBeOnTheScreen();
    expect(screen.getByText('Best month Nov · ₹60/kg')).toBeOnTheScreen();
    // …with a link to the whole review.
    await userEvent.setup().press(screen.getByRole('link', { name: 'See farm review' }));
    expect(router.push).toHaveBeenCalledWith('/farm-review');
    delete mockInsights['15'];
    expect(screen.getByText('Guava · 3 kg')).toBeOnTheScreen();
    expect(screen.queryByText('Grade')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Close form' }));
    mockData.refresh.mockClear();
    screen.getByTestId('harvests-scroll').props.refreshControl.props.onRefresh();
    expect(mockData.refresh).toHaveBeenCalled();
    Object.assign(mockData, { report: { groupBy: 'crop', totals: { weightKg: 1, count: 1 }, groups: [] } });
    await rerender(<HarvestsScreen />);
    expect(screen.getByText('1 harvest')).toBeOnTheScreen();
  });

  test('empty period, errors, switching period, add and back', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { report: { groupBy: 'crop', totals: { weightKg: 0, count: 0 }, groups: [] }, recent: [], error: 'Oops' });
    await render(<HarvestsScreen />);
    expect(screen.getByText('No harvests in this period.')).toBeOnTheScreen();
    expect(screen.getByText(/^No harvests yet\. Tap “\+ Add”, then Harvest/)).toBeOnTheScreen();
    expect(screen.getByText('Oops')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'All time' }));
    expect(mockUseHarvests).toHaveBeenLastCalledWith('all', false);
    await user.press(screen.getByTestId('add-menu'));
    await user.press(screen.getByTestId('add-harvest'));
    expect(router.push).toHaveBeenCalledWith('/owner-add-harvest');
    // Harvest is its own tab now: no section switcher.
    expect(screen.queryByRole('tab', { name: 'Plantings' })).toBeNull();
  });

  test('hides add, delete and totals from people without those permissions', async () => {
    ownerState.farm = { ...ownerFarm, role: 'office' };
    Object.assign(mockData, { recent: [okra] });
    await render(<HarvestsScreen />);
    expect(screen.getByText(/Okra/)).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Okra' }));
    expect(screen.queryByRole('button', { name: 'Delete Okra 29 Nov' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Harvest' })).not.toBeOnTheScreen();
    expect(screen.queryByTestId('harvest-summary')).not.toBeOnTheScreen();
  });

  test('an empty list tells people who can\'t add where harvests come from', async () => {
    ownerState.farm = { ...ownerFarm, role: 'viewer' };
    Object.assign(mockData, { recent: [] });
    await render(<HarvestsScreen />);
    expect(screen.getByText('No harvests yet. They show here as soon as someone adds one.')).toBeOnTheScreen();
  });

  test('Owners and Managers tap a harvest to fix it: only what changed is sent; errors stay on the form', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { recent: [okra], crops: [{ id: '15', name: 'Guava', localName: null }] });
    mockData.fix.mockResolvedValueOnce('Unknown crop').mockResolvedValueOnce(null);
    await render(<HarvestsScreen />);
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    // Opens read only, photos first; the pencil opens the form.
    expect(screen.getByTestId('record-details')).toBeOnTheScreen();
    expect(screen.getByTestId('detail-photos')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Kilograms')).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeOnTheScreen();
    // Nothing changed: Save just closes, nothing is sent.
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.fix).not.toHaveBeenCalled();
    expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('By Ramesh')).toBeOnTheScreen();
    const kg = screen.getByLabelText('Kilograms');
    await user.clear(kg);
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter the kilograms')).toBeOnTheScreen();
    await user.type(kg, '4.5');
    await user.press(screen.getByRole('button', { name: 'Guava' }));
    await user.press(screen.getByRole('button', { name: 'High' })); // tap again: no grade
    await user.clear(screen.getByLabelText('Note'));
    await user.type(screen.getByLabelText('Note'), ' Soft ');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.fix).toHaveBeenCalledWith('1', { weightKg: 4.5, cropId: '15', quality: null, notes: 'Soft' }, []);
    expect(await screen.findByText('Unknown crop')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen();
    expect(screen.getByText('Harvest saved')).toBeOnTheScreen();
  });

  test('a crop that is no longer in the list stays pickable; a new day is sent; Cancel closes', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { recent: [okra], crops: null });
    mockData.fix.mockResolvedValueOnce(null);
    await render(<HarvestsScreen />);
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getAllByRole('button', { name: 'Okra' }).length).toBeGreaterThan(1); // the card and its crop chip
    await user.press(screen.getByRole('button', { name: 'Day before' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.fix).toHaveBeenCalledWith('1', { harvestDate: '2026-11-28' }, []);
    // Cancel goes back to the read-only view; the X closes.
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('record-details')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen();
  });

  test('a harvest with no note or grade: only the new kilograms are sent', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { recent: [guava], crops: [guava.crop] });
    mockData.fix.mockResolvedValueOnce(null);
    await render(<HarvestsScreen />);
    await user.press(screen.getByRole('button', { name: 'Guava' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Kilograms'), '5');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.fix).toHaveBeenCalledWith('2', { weightKg: 35 }, []);
  });

  test('a photo can be added to a harvest when fixing it; a photo alone is a change', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { recent: [guava, okra], crops: [guava.crop, okra.crop] });
    mockData.fix.mockResolvedValue(null);
    await render(<HarvestsScreen />);
    await user.press(screen.getByRole('button', { name: 'Guava' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    (pickPhoto as jest.Mock).mockResolvedValueOnce({ uri: 'file:///late.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByText('Photo'));
    await user.press(screen.getByTestId('take-photo'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.fix).toHaveBeenCalledWith('2', {}, [{ uri: 'file:///late.jpg', mimeType: 'image/jpeg' }]);
    expect(screen.getByText('Harvest saved')).toBeOnTheScreen();
    // One with photos shows them and offers to add another.
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Add a photo')).toBeOnTheScreen();
  });

  test('delete asks first, then deletes, showing any error', async () => {
    const user = userEvent.setup();
    Object.assign(mockData, { recent: [okra] });
    mockData.remove.mockResolvedValueOnce('Not allowed').mockResolvedValueOnce(null);
    await render(<HarvestsScreen />);
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(mockData.remove).toHaveBeenCalledWith('1');
    expect(await screen.findByText('Not allowed')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(screen.queryByTestId('edit-sheet')).not.toBeOnTheScreen();
    expect(screen.getByText('Harvest deleted')).toBeOnTheScreen();
  });
});

describe('Harvests: swipe to delete', () => {
  const swipeOpen = async (id: string) => {
    const row = screen.getByTestId(`harvest-${id}-row`);
    row.props.onStartShouldSetResponderCapture({ nativeEvent: { pageX: 300, pageY: 10 } });
    await act(async () => row.props.onResponderRelease({ nativeEvent: { pageX: 150, pageY: 10 } }));
  };
  afterEach(() => jest.useRealTimers());

  test('swipe, Delete: gone at once with Undo; the delete is sent only when Undo has gone', async () => {
    jest.useFakeTimers();
    Object.assign(mockData, { recent: [okra, guava] });
    mockData.remove.mockResolvedValue(null);
    await render(<HarvestsScreen />);
    await swipeOpen('1');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete Okra 3 kg' }));
    expect(screen.queryByText('Okra')).not.toBeOnTheScreen();
    expect(screen.getByText('Harvest deleted')).toBeOnTheScreen();
    // Undo brings it back and nothing is sent.
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    await act(async () => jest.advanceTimersByTime(10000));
    expect(mockData.remove).not.toHaveBeenCalled();
    // Again, and let the Undo go.
    await swipeOpen('2');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete Guava 3 kg' }));
    await act(async () => jest.advanceTimersByTime(6000));
    expect(mockData.remove).toHaveBeenCalledWith('2');
  });

  test('a refused delete brings the harvest back and says why; leaving the screen sends waiting ones', async () => {
    jest.useFakeTimers();
    Object.assign(mockData, { recent: [okra, guava] });
    mockData.remove.mockResolvedValueOnce('Your role can\'t do this.').mockResolvedValue(null);
    const { unmount } = await render(<HarvestsScreen />);
    await fireEvent(screen.getByTestId('harvest-1'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    await act(async () => jest.advanceTimersByTime(6000));
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    expect(screen.getByText('Your role can\'t do this.')).toBeOnTheScreen();
    await fireEvent(screen.getByTestId('harvest-2'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(mockData.remove).toHaveBeenCalledTimes(1);
    await unmount();
    expect(mockData.remove).toHaveBeenLastCalledWith('2');
  });

  test('people who can\'t delete get no swipe', async () => {
    ownerState.farm = { ...ownerFarm, role: 'viewer' };
    Object.assign(mockData, { recent: [okra] });
    await render(<HarvestsScreen />);
    expect(screen.queryByTestId('harvest-1-row')).not.toBeOnTheScreen();
  });
});

describe('Owner Add Harvest', () => {
  test('the farm\'s recent harvests come first under Recent; search finds the rest; the pick is remembered', async () => {
    const user = userEvent.setup();
    const today = todayISO(); // the farm's day, as the app saves it (UTC's day differs late in the UTC evening)
    const names = ['Okra', 'Guava', 'Palak', 'Methi leaves', 'Tomato', 'Brinjal', 'Bottle Gourd', 'Ridge Gourd', 'Chilli', 'Peas'];
    mockData.crops = names.map((name, i) => ({ id: String(i + 1), name, localName: null }));
    mockData.recent = [{ ...okra, crop: { id: '2', name: 'Guava', localName: null }, harvestDate: `${today}T00:00:00.000Z` }];
    mockData.add.mockResolvedValue(null);
    await render(<OwnerAddHarvestScreen />);
    expect(within(screen.getByTestId('recent-crops')).getByRole('button', { name: 'Guava' })).toBeOnTheScreen();
    expect(screen.getAllByRole('button', { name: 'Guava' })).toHaveLength(1); // not listed twice
    await user.type(screen.getByLabelText('Search crop'), 'gourd');
    expect(screen.queryByTestId('recent-crops')).not.toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Okra' })).not.toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Ridge Gourd' }));
    await user.press(screen.getByLabelText('Clear search'));
    // The pick stays in sight in the Recent row; the rest wait behind "All crops".
    expect(within(screen.getByTestId('recent-crops')).getByRole('button', { name: 'Ridge Gourd', selected: true })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Okra' })).not.toBeOnTheScreen();
    await user.press(screen.getByRole('link', { name: 'All crops (8)' }));
    expect(screen.getByRole('button', { name: 'Okra' })).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Search crop'), 'zzz');
    expect(screen.getByText(/No crop matches/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: '1' }));
    await user.press(screen.getByTestId('save-harvest'));
    expect(mockData.add).toHaveBeenCalledWith(expect.objectContaining({ cropId: '8' }));
    await waitFor(async () => expect(await loadCropPicks(`farm.${ownerFarm.id}`)).toEqual([{ cropId: '8', date: today, kg: 1 }]));
  });


  test('needs an owner sign-in', async () => {
    ownerState.farm = null;
    await render(<OwnerAddHarvestScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('loading, and a load error with retry', async () => {
    const { rerender } = await render(<OwnerAddHarvestScreen />);
    expect(screen.queryByText('Which crop?')).not.toBeOnTheScreen();
    mockData.error = 'No internet connection';
    await rerender(<OwnerAddHarvestScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: /Try again/ }));
    expect(mockData.refresh).toHaveBeenCalled();
  });

  test('first visit with no signal: says so and retries, not an endless spinner', async () => {
    Object.assign(mockData, { offline: true });
    await render(<OwnerAddHarvestScreen />);
    mockData.refresh.mockClear();
    await userEvent.setup().press(screen.getByTestId('offline-line'));
    expect(screen.getByText('Offline · will load when there is signal')).toBeOnTheScreen();
    expect(mockData.refresh).toHaveBeenCalled();
  });

  test('owners pick the day on a calendar (today by default); crop names Hindi first', async () => {
    const user = userEvent.setup();
    mockData.crops = [{ id: '17', name: 'Okra', localName: 'भिंडी' }];
    mockData.add.mockResolvedValue(null);
    await render(<OwnerAddHarvestScreen />);
    // Crop names are Hindi first, English under it, even on English-only owner screens.
    expect(screen.getByText('भिंडी')).toBeOnTheScreen();
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    expect(screen.queryByText('कौन सी फसल?')).not.toBeOnTheScreen();
    expect(screen.getByTestId('date-value')).toHaveTextContent(/Today/);
    const lastMonth = shiftDate(`${todayISO().slice(0, 7)}-01`, -1).slice(0, 7);
    await user.press(screen.getByRole('button', { name: 'Pick a day' }));
    await user.press(screen.getByRole('button', { name: 'Month before' }));
    await user.press(screen.getByRole('button', { name: `${lastMonth}-02` }));
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    for (const k of ['9', '9']) await user.press(screen.getByRole('button', { name: k }));
    await user.press(screen.getByTestId('save-harvest'));
    // 99 kg looks high, so the check shows first, with the day picked.
    expect(screen.getAllByText(formatDate(`${lastMonth}-02`))).toHaveLength(2);
  });

  test('sends the harvest; stays with the error if refused, leaves when saved', async () => {
    const user = userEvent.setup();
    mockData.crops = [{ id: '17', name: 'Okra', localName: 'भिंडी' }];
    mockData.add.mockResolvedValueOnce('Unknown crop').mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await render(<OwnerAddHarvestScreen />);
    expect(screen.queryByTestId('mode-badge')).toBeNull(); // an Owner has no role chip
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: '5' }));
    await user.press(screen.getByTestId('save-harvest'));
    expect(mockData.add).toHaveBeenCalledWith(expect.objectContaining({ cropId: '17', kg: 5 }));
    expect(await screen.findByText('Unknown crop')).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
    await user.press(screen.getByTestId('save-harvest'));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByTestId('save-harvest'));
    expect(router.replace).toHaveBeenCalledWith('/harvests');
  });
});

test('offline: a calm grey line instead of a red error or an endless spinner; tap to try now', async () => {
  Object.assign(mockData, { offline: true });
  const r = await render(<HarvestsScreen />);
  expect(screen.getByText('Offline · will load when there is signal')).toBeOnTheScreen();
  expect(screen.getByText('Shows when there is signal.')).toBeOnTheScreen();
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  expect(screen.queryByRole('alert')).not.toBeOnTheScreen();
  Object.assign(mockData, { recent: [okra] });
  await r.rerender(<HarvestsScreen />);
  mockData.refresh.mockClear();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(screen.getByText('Offline, will update')).toBeOnTheScreen();
  expect(mockData.refresh).toHaveBeenCalled();
});

describe('Owner Add Harvest: a plain photo', () => {
  test('the photo is just saved with the harvest; nothing is read from it', async () => {
    const user = userEvent.setup();
    mockData.crops = [{ id: '1', name: 'Okra', localName: null }, { id: '2', name: 'Guava', localName: null }];
    mockData.add.mockResolvedValue(null);
    await render(<OwnerAddHarvestScreen />);
    expect(screen.queryByTestId('photo-first')).not.toBeOnTheScreen();
    (pickPhoto as jest.Mock).mockResolvedValueOnce({ uri: 'file:///scale.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByText('Photo of the scale'));
    await user.press(screen.getByTestId('take-photo'));
    expect(screen.getByLabelText('Weight 0 kg')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Guava' }));
    await user.press(screen.getByRole('button', { name: '4' }));
    await user.press(screen.getByTestId('save-harvest'));
    expect(mockData.add).toHaveBeenCalledWith(expect.objectContaining({ cropId: '2', kg: 4, photos: [{ uri: 'file:///scale.jpg', mimeType: 'image/jpeg' }] }));
  });
});

describe('Owner Add Harvest: AI autofill behind a switch', () => {
  const crops = [
    { id: '1', name: 'Okra', localName: null },
    { id: '2', name: 'Guava', localName: null },
    { id: '3', name: 'Palak', localName: null },
  ];
  const takePhoto = async (user: ReturnType<typeof userEvent.setup>, uri: string, mimeType = 'image/jpeg') => {
    (pickPhoto as jest.Mock).mockResolvedValueOnce({ uri, mimeType });
    await user.press(screen.getByTestId('add-photo'));
    await user.press(screen.getByTestId('take-photo'));
  };

  test('farm help off: no switch, a plain photo', async () => {
    mockData.crops = crops;
    await render(<OwnerAddHarvestScreen />);
    expect(screen.queryByTestId('autofill-switch')).not.toBeOnTheScreen();
  });

  test('on by default: the photo comes first and fills the form; switched off (remembered), it is a plain photo', async () => {
    const user = userEvent.setup();
    mockData.crops = crops;
    mockData.recent = [{ ...okra, crop: { id: '1', name: 'Okra', localName: null }, harvestDate: `${todayISO()}T00:00:00.000Z` }];
    mockData.add.mockResolvedValue(null);
    let answer!: (v: unknown) => void;
    mockReader.fn = jest.fn(() => new Promise((r) => (answer = r)));
    const first = await render(<OwnerAddHarvestScreen />);
    expect(screen.getByTestId('autofill-switch')).toHaveProp('value', true);
    expect(within(screen.getByTestId('photo-first')).getByText('Photo of the scale: fills the form')).toBeOnTheScreen();
    await takePhoto(user, 'file:///scale.jpg');
    expect(mockReader.fn).toHaveBeenCalledWith({ uri: 'file:///scale.jpg', mimeType: 'image/jpeg' });
    expect(screen.getByText('Reading the photo…')).toBeOnTheScreen();
    await act(async () => answer({ kg: 8.4, cropId: '2' }));
    expect(screen.getByTestId('photo-read')).toHaveTextContent(/From the photo: Guava, 8.4 kg. Check it before saving./);
    expect(screen.getByLabelText('Weight 8.4 kg')).toBeOnTheScreen();
    expect(within(screen.getByTestId('recent-crops')).getByRole('button', { name: 'Guava', selected: true })).toBeOnTheScreen();
    // A video is never read.
    await takePhoto(user, 'file:///clip.mp4', 'video/mp4');
    expect(mockReader.fn).toHaveBeenCalledTimes(1);
    await user.press(screen.getByTestId('save-harvest'));
    expect(mockData.add).toHaveBeenCalledWith(expect.objectContaining({ cropId: '2', kg: 8.4 }));
    // Switched off: the note goes, the photo is plain and moves down.
    await act(async () => fireEvent(screen.getByTestId('autofill-switch'), 'valueChange', false));
    expect(screen.queryByTestId('photo-read')).not.toBeOnTheScreen();
    expect(screen.getByTestId('photo-section')).toBeOnTheScreen();
    await first.unmount();
    // Remembered on this phone.
    await render(<OwnerAddHarvestScreen />);
    await waitFor(() => expect(screen.getByTestId('autofill-switch')).toHaveProp('value', false));
    await takePhoto(user, 'file:///plain.jpg');
    expect(mockReader.fn).toHaveBeenCalledTimes(1);
  });

  test('never replaces what was filled in; failures just say so', async () => {
    const user = userEvent.setup();
    mockData.crops = crops;
    mockReader.fn = jest.fn()
      .mockResolvedValueOnce({ kg: 9, cropId: '3' })
      .mockResolvedValueOnce('No signal to read the photo. Fill in the form by hand.')
      .mockResolvedValueOnce({ kg: null, cropId: '99' })
      .mockResolvedValueOnce({ kg: 5, cropId: null });
    await render(<OwnerAddHarvestScreen />);
    await waitFor(() => expect(screen.getByTestId('photo-first')).toBeOnTheScreen());
    await user.press(screen.getByRole('button', { name: 'Guava' }));
    await user.press(screen.getByRole('button', { name: '2' }));
    await takePhoto(user, 'file:///a.jpg');
    expect(await screen.findByTestId('photo-read')).toHaveTextContent(/From the photo: Palak, 9 kg./);
    expect(screen.getByLabelText('Weight 2 kg')).toBeOnTheScreen();
    await takePhoto(user, 'file:///b.jpg');
    expect(await screen.findByText('No signal to read the photo. Fill in the form by hand.')).toBeOnTheScreen();
    await takePhoto(user, 'file:///c.jpg');
    expect(await screen.findByText('Couldn’t read the scale or the crop. Fill them in.')).toBeOnTheScreen();
    await takePhoto(user, 'file:///d.jpg');
    expect(await screen.findByText(/From the photo: 5 kg/)).toBeOnTheScreen();
    await user.press(screen.getAllByLabelText('Remove harvest photo')[0]);
    expect(mockReader.fn).toHaveBeenCalledTimes(4);
  });
});

describe('Owner Add Harvest: likely duplicates', () => {
  test('a harvest like one the farm already has that day asks first, naming the day', async () => {
    const user = userEvent.setup();
    const day = shiftDate(todayISO(), -2);
    mockData.crops = [{ id: '17', name: 'Okra', localName: null }];
    mockData.recent = [{ ...okra, harvestDate: `${day}T00:00:00.000Z`, weightKg: 3 }];
    await render(<OwnerAddHarvestScreen />);
    await user.press(within(screen.getByTestId('recent-crops')).getByRole('button', { name: 'Okra' }));
    await user.press(screen.getByRole('button', { name: '3' }));
    await user.press(screen.getByLabelText('Day before'));
    await user.press(screen.getByLabelText('Day before'));
    await user.press(screen.getByTestId('save-harvest'));
    expect(within(screen.getByTestId('entry-check')).getByText(`3 kg of this crop is already saved for ${formatDate(day)}. Is this a new harvest?`)).toBeOnTheScreen();
    expect(mockData.add).not.toHaveBeenCalled();
  });
});

// pinToday() fakes Date for one test; put the real clock back after each.
afterEach(() => jest.useRealTimers());
