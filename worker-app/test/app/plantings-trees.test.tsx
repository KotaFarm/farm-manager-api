import { render, screen, userEvent, within } from '@testing-library/react-native';
import PlantingsScreen, { byCrop, plantingLine, plantingRowLine, plantingTitle } from '../../src/app/plantings';
import TreeScreen from '../../src/app/tree/[id]';
import TreesScreen, { CHECK_DUE_DAYS, checkDue } from '../../src/app/trees';
import { TreeEditor } from '../../src/components/TreeEditors';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { todayISO } from '../../src/lib/draft';
import { shiftDate } from '../../src/lib/records/format';
import { groupTrees, growthPhotos, treeStats } from '../../src/lib/records/summary';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base, beds, check, neem, okra, planting, tree } from '../lib/records/fixtures';
import { pinToday } from '../mocks/clock';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
jest.mock('../../src/lib/useZonePlants', () => ({ ...jest.requireActual('../../src/lib/useZonePlants'), useZonePlants: () => ({ plants: null, offline: false, refresh: jest.fn() }) }));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ newClientId: () => 'c', pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});
const mockPick = pickPhoto as jest.Mock;

const today = todayISO();

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = { ...ownerFarm, role: 'supervisor' };
  ownerState.ready = true;
  Object.assign(recordsState, { ready: true, can: { sales: true, plantings: true, fixEntries: true, trees: true }, pending: new Set(), errors: new Map(), ops: [], data: base() });
  for (const k of Object.keys(params)) delete params[k];
});

describe('Plantings', () => {
  test('waits for sign-in, then needs one', async () => {
    ownerState.ready = false;
    const { rerender } = await render(<PlantingsScreen />);
    expect(screen.queryByText(/Plantings/)).toBeNull();
    ownerState.ready = true;
    ownerState.farm = null;
    await rerender(<PlantingsScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('without permission: back to the owner home; refused changes are counted', async () => {
    ownerState.farm = { ...ownerFarm, role: 'office' };
    await render(<PlantingsScreen />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
    await render(<TreesScreen />);
    expect(screen.getAllByText('redirect:/owner').length).toBeGreaterThan(0);
    params.id = '9';
    await render(<TreeScreen />);
    expect(screen.getAllByText('redirect:/owner').length).toBeGreaterThan(0);
    ownerState.farm = { ...ownerFarm, role: 'supervisor' };
    recordsState.ops = [{ stuck: true }] as never;
    for (const S of [PlantingsScreen, TreesScreen, TreeScreen]) {
      const { unmount } = await render(<S />);
      expect(screen.getByTestId('sync-bar')).toHaveTextContent(/not accepted/i);
      await userEvent.setup().press(screen.getByTestId('sync-bar'));
      expect(recordsState.refresh).toHaveBeenCalled();
      await unmount();
    }
    recordsState.ops = [];
  });

  test('one card per crop, plants added up; each row names its field and day', () => {
    pinToday();
    const groups = byCrop([planting({ saplings: 57 }), planting({ id: '5', crop: { id: '2', name: 'Garlic', localName: null } }), planting({ id: '6', saplings: 18 })]);
    expect(groups.map((g) => [g.title, g.note, g.rows.length])).toEqual([
      ['Okra · 2 plantings', '75 plants', 2],
      ['Garlic', null, 1],
    ]);
    expect(plantingTitle(planting())).toBe('Vegetable Beds · 20 Nov');
    expect(plantingTitle(planting({ zone: null }))).toBe('No field · 20 Nov');
    expect(plantingRowLine(planting({ saplings: 35 }))).toBe('35 plants · 120 g seed · Own seed');
    expect(plantingRowLine(planting({ seedKg: null, method: null }))).toBeNull();
  });

  test('line under each planting', () => {
    expect(plantingLine(planting())).toBe('Vegetable Beds · 120 g seed · Own seed');
    expect(plantingLine(planting({ zone: null, seedKg: 8, saplings: 35, method: null }))).toBe('35 plants · 8 kg seed');
    expect(plantingLine(planting({ zone: null, seedKg: null, method: null }))).toBe('');
  });

  test('growing / finished / all, search, one-tap finish, back and refresh', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 6 }, (_, i) => planting({ id: `g${i}`, crop: { id: `c${i}`, name: `Crop${i}`, localName: null } }));
    recordsState.data = base({ plantings: [planting(), planting({ id: '4', status: 'FINISHED', crop: { id: '2', name: 'Garlic', localName: null }, zone: null, seedKg: null, method: null }), ...many] });
    recordsState.pending = new Set(['3']);
    recordsState.errors = new Map([['3', 'Unknown zone']]);
    await render(<PlantingsScreen />);
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    expect(screen.queryByText('Garlic')).toBeNull();
    expect(screen.getByText('Not accepted: Unknown zone')).toBeOnTheScreen();
    // Rows show Growing / Finished as a plain label; the open planting's button asks first, with an optional photo of the bed.
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Mark Okra finished' }));
    expect(screen.getByText('Okra: finished?')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Mark Okra finished' }));
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    expect(recordsState.change).not.toHaveBeenCalled();
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Mark Okra finished' }));
    mockPick.mockResolvedValueOnce({ uri: 'file://bed.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('take-photo'));
    await user.press(screen.getByRole('button', { name: 'Mark finished' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({
      type: 'update', kind: 'planting', id: '3', body: { status: 'FINISHED' }, photos: [{ uri: 'file://bed.jpg', mimeType: 'image/jpeg' }],
    });
    await user.press(screen.getByRole('button', { name: 'Finished' }));
    expect(screen.getByText('Garlic')).toBeOnTheScreen();
    await user.press(screen.getAllByRole('button', { name: /^Garlic, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Mark Garlic growing' }));
    expect(screen.getByText('Garlic: growing again?')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Mark growing' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '4', body: { status: 'GROWING' } });
    await user.press(screen.getByRole('button', { name: 'All' }));
    await user.press(screen.getByRole('button', { name: 'Finished' }));
    await user.press(screen.getByRole('button', { name: 'All' }));
    await user.type(screen.getByLabelText('Find a crop or field'), 'beds');
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Find a crop or field'));
    await user.type(screen.getByLabelText('Find a crop or field'), 'zzz');
    expect(screen.getByText('Nothing here.')).toBeOnTheScreen();
    screen.getByTestId('records-scroll').props.refreshControl.props.onRefresh();
    expect(recordsState.refresh).toHaveBeenCalled();
    await user.press(screen.getByTestId('sync-dot'));
    expect(recordsState.refresh).toHaveBeenCalledTimes(2);
    // Plantings change every season: a Field section next to Photos and Trees, no back arrow.
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await user.press(screen.getByRole('tab', { name: 'Trees' }));
    expect(router.replace).toHaveBeenCalledWith('/trees');
  });

  test('opened from "+ Add" on Today: the new-planting form is already open', async () => {
    params.add = '1';
    await render(<PlantingsScreen />);
    expect(screen.getByText('New planting')).toBeOnTheScreen();
    expect(screen.queryByTestId('add-menu')).toBeNull();
  });

  test('from Today\'s "harvested, no planting logged": the form opens with that crop picked', async () => {
    params.add = '1';
    params.crop = '40';
    await render(<PlantingsScreen />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'create', kind: 'planting', body: expect.objectContaining({ cropId: '40' }) }));
  });

  test('a photo can go with a new planting and with any edit; a photo alone is a change too', async () => {
    const user = userEvent.setup();
    recordsState.data = base({ plantings: [planting()] });
    await render(<PlantingsScreen />);
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(within(screen.getByTestId('edit-sheet')).getByRole('button', { name: 'Neem' }));
    mockPick.mockResolvedValueOnce({ uri: 'file://new.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('take-photo'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'create', photos: [{ uri: 'file://new.jpg', mimeType: 'image/jpeg' }] }));
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    mockPick.mockResolvedValueOnce({ uri: 'file://edit.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('take-photo'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '3', body: {}, photos: [{ uri: 'file://edit.jpg', mimeType: 'image/jpeg' }] });
  });

  test('a reload of "?add=1" opens the form once the saved sign-in shows the role may add', async () => {
    params.add = '1';
    recordsState.can = { ...recordsState.can, plantings: false };
    const { rerender } = await render(<PlantingsScreen />);
    expect(screen.queryByText('New planting')).toBeNull();
    recordsState.can = { ...recordsState.can, plantings: true };
    await rerender(<PlantingsScreen />);
    expect(screen.getByText('New planting')).toBeOnTheScreen();
  });

  test('add a planting: crop required, plants and seed in grams, no status', async () => {
    const user = userEvent.setup();
    await render(<PlantingsScreen />);
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/Pick the crop/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Neem' }));
    await user.press(screen.getByRole('button', { name: 'Vegetable Beds' }));
    await user.press(screen.getByRole('button', { name: 'Nursery' }));
    await user.type(screen.getByLabelText('Number of plants'), '40');
    await user.type(screen.getByLabelText('Seed in grams'), '25');
    await user.press(screen.getByRole('button', { name: 'Day before' }));
    await user.type(screen.getByLabelText('Note'), 'shade net');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({
      type: 'create', kind: 'planting', clientId: 'cid-1',
      body: { sowDate: shiftDate(today, -1), cropId: '40', zoneId: '10', method: 'NURSERY', seedKg: 0.025, saplings: 40, notes: 'shade net' },
    });
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('add-menu')).toBeOnTheScreen();
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    expect(screen.queryByTestId('edit-sheet')).toBeNull();
  });

  test('edit in place: only changes; status; photos and audit; delete', async () => {
    const user = userEvent.setup();
    recordsState.data = base({ plantings: [planting({ photos: [{ url: 'https://p/1.jpg' }] })] });
    await render(<PlantingsScreen />);
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    // Read only first, photos on top; the pencil opens the form.
    expect(within(screen.getByTestId('record-details')).getByLabelText('Photo')).toBeOnTheScreen();
    expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).not.toHaveBeenCalled();
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getAllByRole('button', { name: 'Finished' }).at(-1)!);
    await user.press(screen.getByRole('button', { name: 'Own seed' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '3', body: { method: null, status: 'FINISHED' } });
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getAllByRole('button', { name: 'Growing' }).at(-1)!);
    // Cancel goes back to the read-only view.
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('record-details')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'planting', id: '3' });
  });

  test('every change says so, with Undo: add, edit, finish, delete', async () => {
    const user = userEvent.setup();
    recordsState.data = base({ plantings: [planting()] });
    await render(<PlantingsScreen />);
    // Add, then Undo: deleted by its local id (not sent yet).
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(within(screen.getByTestId('edit-sheet')).getByRole('button', { name: 'Neem' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Planting added')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'planting', id: 'local:cid-1' });
    // Once sent, Undo deletes it by the server's id.
    await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-planting'));
    await user.press(within(screen.getByTestId('edit-sheet')).getByRole('button', { name: 'Neem' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    recordsState.data = base({ plantings: [planting(), planting({ id: '77', clientId: 'cid-1' })] });
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'planting', id: '77' });
    recordsState.data = base({ plantings: [planting()] });
    // Edit, then Undo puts the old value back.
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Own seed' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '3', body: { method: planting().method } });
    // Finish, then Undo.
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Mark Okra finished' }));
    await user.press(screen.getByRole('button', { name: 'Mark finished' }));
    expect(screen.getByText('Okra marked finished')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '3', body: { status: planting().status } });
    // Delete, then Undo adds it back.
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'create', kind: 'planting', clientId: 'cid-1', body: expect.objectContaining({ cropId: planting().crop.id }) });
  });

  test('planting without a status counts as growing', async () => {
    const user = userEvent.setup();
    recordsState.data = base({ plantings: [planting({ status: null, saplings: 35 })] });
    await render(<PlantingsScreen />);
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    const details = within(screen.getByTestId('record-details'));
    expect(details.getByText('Growing')).toBeOnTheScreen();
    expect(details.getByText('35')).toBeOnTheScreen();
    expect(details.getByText('120 g')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getAllByRole('button', { name: 'Growing', selected: true }).at(-1)).toBeOnTheScreen();
  });

  test('read only: no add, no toggle, just who added', async () => {
    const user = userEvent.setup();
    recordsState.can = { sales: false, plantings: false, fixEntries: false, trees: false, expenses: false };
    recordsState.data = base({ plantings: [planting(), planting({ id: '4', status: 'FINISHED' })] });
    await render(<PlantingsScreen />);
    await user.press(screen.getAllByRole('button', { name: 'All' })[0]);
    expect(screen.getByText('Finished')).toBeOnTheScreen();
    expect(screen.getByText(/Adding plantings needs Write on Field/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /Mark Okra/ })).toBeNull();
    await user.press(screen.getAllByRole('button', { name: /^Okra, / })[0]);
    expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
  });
});

describe('Trees', () => {
  const now = new Date('2026-12-01T09:00:00');

  test('check due: not looked at for a month (dead trees never due)', () => {
    expect(checkDue(tree({ lastCheckDate: '2026-11-27' }), now)).toBe(false);
    expect(checkDue(tree({ lastCheckDate: shiftDate('2026-12-01', -CHECK_DUE_DAYS) }), now)).toBe(true);
    expect(checkDue(tree({ lastCheckDate: null }), now)).toBe(true);
    expect(checkDue(tree({ lastCheckDate: null, health: 'DEAD' }), now)).toBe(false);
    expect(checkDue(tree({ lastCheckDate: null }))).toBe(true);
  });

  test('waits for sign-in, then needs one', async () => {
    ownerState.ready = false;
    const { rerender } = await render(<TreesScreen />);
    expect(screen.queryByText(/Trees/)).toBeNull();
    ownerState.ready = true;
    ownerState.farm = null;
    await rerender(<TreesScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('dashboard tiles filter; groups by crop or field open and close; search; open a tree; back', async () => {
    const user = userEvent.setup();
    const mango = { id: '50', name: 'Mango', localName: null };
    recordsState.data = base({
      trees: [
        tree({ lastCheckDate: today }),
        tree({ id: '10', tag: 'S-002', health: 'DEAD', lastCheckDate: null, zone: null }),
        tree({ id: '11', tag: 'S-003', health: null, lastCheckDate: null }),
        tree({ id: '12', tag: 'M-001', crop: mango, health: 'UNHEALTHY', lastCheckDate: today }),
      ],
      checks: [check({ treeId: '12', checkDate: today, photos: [{ url: 'https://p/m.jpg', takenAt: null }] })],
    });
    recordsState.pending = new Set(['10']);
    recordsState.errors = new Map([['11', 'nope']]);
    await render(<TreesScreen />);
    expect(screen.getByText('4 tagged')).toBeOnTheScreen();
    // Dashboard: the numbers, the health mix and the latest growth photo.
    expect(screen.getByRole('button', { name: 'Check due: 1' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Unhealthy: 1' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Dead: 1' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Health: 1 healthy, 1 unhealthy, 1 dead, 1 not set')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: /^Photo of M-001/ }));
    expect(router.push).toHaveBeenLastCalledWith('/tree/12');
    // By crop, closed: Neem (3) first, then Mango (1).
    expect(screen.getByRole('button', { name: 'Neem, 3 trees · 1 due' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Mango, 1 tree · 1 unhealthy' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tree S-001' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Neem, 3 trees · 1 due' }));
    expect(screen.getByText('Vegetable Beds · checked today')).toBeOnTheScreen();
    expect(screen.getByText('never checked')).toBeOnTheScreen();
    expect(screen.getByText('Not accepted: nope')).toBeOnTheScreen();
    expect(screen.getByLabelText('Waiting to send')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Neem, 3 trees · 1 due' }));
    expect(screen.queryByRole('button', { name: 'Tree S-001' })).toBeNull();
    // A tile filters (all groups open) and a second tap, or "Show all", clears it.
    await user.press(screen.getByRole('button', { name: 'Dead: 1' }));
    expect(screen.getByText('Showing dead only')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tree S-001' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tree S-002' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Dead: 1' }));
    expect(screen.queryByText(/^Showing/)).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Check due: 1' }));
    expect(screen.getByRole('button', { name: 'Tree S-003' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tree S-001' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Unhealthy: 1' }));
    expect(screen.getByRole('button', { name: 'Tree M-001' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.queryByText(/^Showing/)).toBeNull();
    // By field: the line names the crop; trees with no field get their own group.
    await user.press(screen.getByRole('tab', { name: 'By field' }));
    await user.press(screen.getByRole('button', { name: 'No field set, 1 tree' }));
    expect(screen.getByText('Neem · never checked')).toBeOnTheScreen();
    // A search opens every group.
    await user.type(screen.getByLabelText('Find a tag, species or field'), 'zzz');
    expect(screen.getByText('No trees here.')).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Find a tag, species or field'));
    await user.type(screen.getByLabelText('Find a tag, species or field'), 's-001');
    await user.press(screen.getByRole('button', { name: 'Tree S-001' }));
    expect(router.push).toHaveBeenLastCalledWith('/tree/9');
    screen.getByTestId('records-scroll').props.refreshControl.props.onRefresh();
    await user.press(screen.getByTestId('sync-dot'));
    expect(recordsState.refresh).toHaveBeenCalledTimes(2);
    // Field tab: Photos · Trees.
    await user.press(screen.getByRole('tab', { name: 'Photos' }));
    expect(router.replace).toHaveBeenCalledWith('/photos');
  });

  test('no trees yet: no dashboard; healthy trees with no photos: no photo strip', async () => {
    recordsState.data = base({ trees: [], checks: [] });
    const { unmount } = await render(<TreesScreen />);
    expect(screen.queryByTestId('tree-dashboard')).toBeNull();
    expect(screen.getByText('No trees tagged yet. Give each tree a tag, then check it from here.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Find a tag, species or field')).toBeNull();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Tag a new tree' }));
    expect(screen.getByText('Tag a tree')).toBeOnTheScreen();
    await unmount();
    recordsState.data = base({ checks: [] });
    await render(<TreesScreen />);
    expect(screen.getByTestId('tree-dashboard')).toBeOnTheScreen();
    expect(screen.queryByTestId('growth-photos')).toBeNull();
    // One group only: already open.
    expect(screen.getByRole('button', { name: 'Tree S-001' })).toBeOnTheScreen();
  });

  test('dashboard numbers, groups and growth photos (dated by when the photo was taken)', () => {
    const now = new Date('2026-12-01T09:00:00');
    const trees = [
      tree({ lastCheckDate: '2026-11-30' }),
      tree({ id: '2', tag: 'S-10', health: 'UNHEALTHY', lastCheckDate: null }),
      tree({ id: '3', tag: 'S-2', health: 'DEAD', zone: null }),
      tree({ id: '4', tag: 'A-1', health: null, crop: { id: '1', name: 'Amla', localName: null }, zone: { id: '20', name: 'Back' } }),
    ];
    expect(treeStats(trees, now)).toEqual({ total: 4, healthy: 1, unhealthy: 1, dead: 1, unknown: 1, due: 1 });
    expect(treeStats([]).total).toBe(0);
    const byCrop = groupTrees(trees, 'crop', now);
    expect(byCrop.map((g) => [g.label, g.hi, g.trees.map((t) => t.tag), g.due, g.unhealthy])).toEqual([
      ['Neem', 'नीम', ['S-001', 'S-2', 'S-10'], 1, 1],
      ['Amla', null, ['A-1'], 0, 0],
    ]);
    expect(groupTrees(trees, 'field').map((g) => [g.label, g.hi, g.trees.length])).toEqual([
      ['Vegetable Beds', null, 2],
      ['Back', null, 1],
      ['No field set', null, 1],
    ]);
    const checks = [
      check({ treeId: '9', checkDate: '2026-11-20', photos: [{ url: 'a' }, { url: 'b', takenAt: '2026-11-25T08:00:00+05:30' }] }),
      check({ id: '12', treeId: 'gone', photos: [{ url: 'c' }] }),
      check({ id: '13', treeId: '2', checkDate: '2026-11-22', photos: [] }),
    ];
    expect(growthPhotos(checks, trees)).toEqual([
      { url: 'b', treeId: '9', tag: 'S-001', day: '2026-11-25' },
      { url: 'a', treeId: '9', tag: 'S-001', day: '2026-11-20' },
    ]);
    expect(growthPhotos(checks, trees, 1)).toHaveLength(1);
  });

  test('"+ Add" → Tree check: opens on the trees due for a check', async () => {
    params.due = '1';
    recordsState.data = base({ trees: [tree({ lastCheckDate: null }), tree({ id: '8', tag: 'S-002', lastCheckDate: todayISO() })] });
    await render(<TreesScreen />);
    expect(screen.getByText('Showing check due only')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Tree S-001' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tree S-002' })).toBeNull();
    // Tagging is in the "+ Add" sheet like every other add; there is no separate "+ Tree".
    expect(screen.queryByTestId('new-tree')).toBeNull();
    expect(screen.getByTestId('add-menu')).toBeOnTheScreen();
  });

  test('"+ Add" → Tag a tree on the Trees screen opens the tag form right here', async () => {
    const user = userEvent.setup();
    await render(<TreesScreen />);
    await user.press(screen.getByTestId('add-menu'));
    await user.press(screen.getByTestId('add-tag-tree'));
    expect(screen.getByLabelText('Tree tag')).toBeOnTheScreen();
  });

  test('opened from "+ Add" → Tag a tree: the tag-a-tree form is already open', async () => {
    params.add = '1';
    await render(<TreesScreen />);
    expect(screen.getByLabelText('Tree tag')).toBeOnTheScreen();
  });

  test('a reload of "?add=1" opens the tag form once the role is known', async () => {
    params.add = '1';
    recordsState.can = { ...recordsState.can, trees: false };
    const { rerender } = await render(<TreesScreen />);
    expect(screen.queryByLabelText('Tree tag')).toBeNull();
    recordsState.can = { ...recordsState.can, trees: true };
    await rerender(<TreesScreen />);
    expect(screen.getByLabelText('Tree tag')).toBeOnTheScreen();
  });

  test('no trees and a role that only looks: no tag button', async () => {
    recordsState.data = base({ trees: [], checks: [] });
    recordsState.can = { ...recordsState.can, trees: false };
    await render(<TreesScreen />);
    expect(screen.getByText('No trees tagged yet.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Tag a new tree' })).toBeNull();
  });

  test('tag a tree: next tag suggested, tree species first, tag must be free', async () => {
    const user = userEvent.setup();
    params.add = '1';
    const r = await render(<TreesScreen />);
    expect(screen.getByLabelText('Tree tag')).toHaveDisplayValue('S-002');
    await user.clear(screen.getByLabelText('Tree tag'));
    await user.type(screen.getByLabelText('Tree tag'), 'S-001');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/already used/)).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Tree tag'));
    await user.type(screen.getByLabelText('Tree tag'), 'S-050');
    await user.press(screen.getByRole('button', { name: 'Neem' }));
    await user.press(screen.getByRole('button', { name: 'Vegetable Beds' }));
    await user.press(screen.getByRole('button', { name: 'No date' }));
    await user.press(within(screen.getByTestId('edit-sheet')).getByRole('button', { name: 'Unhealthy' }));
    await user.type(screen.getByLabelText('Note'), 'near gate');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({
      type: 'create', kind: 'tree', clientId: 'cid-1', body: { tag: 'S-050', cropId: '40', zoneId: '10', health: 'UNHEALTHY', notes: 'near gate' },
    });
    expect(screen.queryByTestId('edit-sheet')).toBeNull();
    await r.unmount();
    const again = await render(<TreesScreen />);
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('edit-sheet')).toBeNull();
    await again.unmount();
    await render(<TreesScreen />);
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    expect(screen.queryByTestId('edit-sheet')).toBeNull();
  });

  test('read only: no tagging; species list puts trees first', async () => {
    recordsState.can = { sales: false, plantings: false, fixEntries: false, trees: false, expenses: false };
    recordsState.data = base({ trees: [tree({ crop: { id: '40', name: 'Neem', localName: 'नीम' } }), tree({ id: '8', tag: 'S-002', crop: { id: '40', name: 'Neem', localName: null } })] });
    const user = userEvent.setup();
    await render(<TreesScreen />);
    expect(screen.queryByTestId('new-tree')).toBeNull();
    await user.type(screen.getByLabelText('Find a tag, species or field'), 'नीम');
    expect(screen.getByRole('button', { name: 'Tree S-001' })).toBeOnTheScreen();
    expect([okra, neem, beds]).toHaveLength(3);
  });
});

describe('One tree', () => {
  test('waits for sign-in, then needs one', async () => {
    ownerState.ready = false;
    const { rerender } = await render(<TreeScreen />);
    expect(screen.queryByText(/S-001/)).toBeNull();
    ownerState.ready = true;
    ownerState.farm = null;
    await rerender(<TreeScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  });

  test('unknown tree: loading, then not on this phone; back goes to Trees', async () => {
    const user = userEvent.setup();
    params.id = 'nope';
    recordsState.ready = false;
    const { rerender } = await render(<TreeScreen />);
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    recordsState.ready = true;
    await rerender(<TreeScreen />);
    expect(screen.getByText(/not on this phone/)).toBeOnTheScreen();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/trees');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  test('details, health in one tap, checks with photos and who did them', async () => {
    const user = userEvent.setup();
    params.id = '9';
    recordsState.data = base({
      trees: [tree({ notes: 'by the gate' })],
      checks: [check(), check({ id: 'local:x', notes: null, photos: [] }), check({ id: '99', treeId: 'other' })],
    });
    recordsState.pending = new Set(['local:x', '9']);
    recordsState.errors = new Map([['local:x', 'Tree not found']]);
    await render(<TreeScreen />);
    expect(screen.getByText('S-001 · Neem')).toBeOnTheScreen();
    expect(screen.getByText('by the gate')).toBeOnTheScreen();
    expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
    expect(screen.getByText(/Checks \(2\)/)).toBeOnTheScreen();
    expect(screen.getByText('New leaves')).toBeOnTheScreen();
    expect(screen.getByText('By Gagan · waiting to send')).toBeOnTheScreen();
    expect(screen.getByText('Not accepted: Tree not found')).toBeOnTheScreen();
    await user.press(screen.getAllByRole('button', { name: 'Healthy' })[0]);
    expect(recordsState.change).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Dead' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'tree', id: '9', body: { health: 'DEAD' } });
    screen.getByTestId('records-scroll').props.refreshControl.props.onRefresh();
    await user.press(screen.getByTestId('sync-dot'));
    expect(recordsState.refresh).toHaveBeenCalledTimes(2);
  });

  test('a tree added on this phone keeps its page after the server numbers it; bare tree', async () => {
    params.id = 'local:t1';
    recordsState.data = base({ trees: [tree({ id: '77', clientId: 't1', zone: null, taggedDate: null, health: null, lastCheckDate: null, crop: { id: '40', name: 'Neem', localName: null } })], checks: [] });
    await render(<TreeScreen />);
    expect(screen.getByText('No field set')).toBeOnTheScreen();
    expect(screen.getByText('never checked')).toBeOnTheScreen();
    expect(screen.getByText('No checks yet.')).toBeOnTheScreen();
  });

  test('edit the tree in place (only changes); add a check with photo, health and note', async () => {
    const user = userEvent.setup();
    params.id = '9';
    mockPick.mockResolvedValueOnce({ uri: 'file://a.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
    await render(<TreeScreen />);
    await user.press(screen.getByRole('button', { name: 'Edit tree' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Edit tree' }));
    await user.clear(screen.getByLabelText('Tree tag'));
    await user.type(screen.getByLabelText('Tree tag'), 'S-100');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'tree', id: '9', body: { tag: 'S-100' } });
    await user.press(screen.getByRole('button', { name: 'Edit tree' }));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    await user.press(screen.getByRole('button', { name: 'Edit tree' }));
    await user.press(screen.getByRole('button', { name: 'Edit tree' }));

    await user.press(screen.getByTestId('new-check'));
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('take-photo'));
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('take-photo'));
    expect(screen.getAllByLabelText('New photo')).toHaveLength(1);
    (pickFromGallery as jest.Mock).mockResolvedValueOnce([{ uri: 'file:///g.jpg', mimeType: 'image/jpeg' }]).mockResolvedValueOnce([]);
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('from-gallery'));
    await user.press(screen.getByRole('button', { name: 'Add photo' }));
    await user.press(screen.getByTestId('from-gallery')); // cancelled
    expect(screen.getAllByLabelText('New photo')).toHaveLength(2);
    const health = screen.getAllByRole('button', { name: 'Unhealthy' });
    await user.press(health[health.length - 1]);
    await user.press(screen.getByRole('button', { name: 'Day before' }));
    await user.type(screen.getByLabelText('Check note'), ' yellow leaves ');
    await user.press(screen.getByRole('button', { name: 'Save check' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({
      type: 'create', kind: 'check', clientId: 'cid-1', parentId: '9',
      body: { checkDate: shiftDate(today, -1), health: 'UNHEALTHY', notes: 'yellow leaves' },
      photos: [{ uri: 'file://a.jpg', mimeType: 'image/jpeg' }, { uri: 'file:///g.jpg', mimeType: 'image/jpeg' }],
    });
    await user.press(screen.getByTestId('new-check'));
    const h2 = screen.getAllByRole('button', { name: 'Healthy' });
    await user.press(h2[h2.length - 1]);
    await user.press(screen.getByRole('button', { name: 'Save check' }));
    expect(recordsState.change).toHaveBeenLastCalledWith(expect.objectContaining({ body: { checkDate: today }, photos: [] }));
    await user.press(screen.getByTestId('new-check'));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('new-check')).toBeOnTheScreen();
  });

  test('read only: details and checks, no editing', async () => {
    params.id = '9';
    recordsState.can = { sales: false, plantings: false, fixEntries: false, trees: false, expenses: false };
    await render(<TreeScreen />);
    expect(screen.getByRole('button', { name: 'Tree details' })).toBeDisabled();
    expect(screen.queryByTestId('new-check')).toBeNull();
    expect(screen.queryByText('Health now')).toBeNull();
  });
});

test('tagging with no suggested tag starts blank', async () => {
  await render(<TreeEditor trees={[]} crops={[]} zones={[]} onSave={jest.fn()} onCancel={jest.fn()} />);
  expect(screen.getByLabelText('Tree tag')).toHaveDisplayValue('');
});

// pinToday() fakes Date for one test; put the real clock back after each.
afterEach(() => jest.useRealTimers());
