import { render, screen, userEvent } from '@testing-library/react-native';
import { CHECKS_SHOWN, PlantingChecksCard, checkRows } from '../../src/components/PlantingChecksCard';
import type { PlantingChecks } from '../../src/lib/types';
import { router } from '../mocks/expo-router';
import { recordsState } from '../mocks/records';
import { base, planting } from '../lib/records/fixtures';
import { pinToday } from '../mocks/clock';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/components/FeatureTip', () => ({ FeatureTip: () => null }));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ pickPhoto: jest.fn(async () => ({ uri: 'file://bed.jpg', mimeType: 'image/jpeg' })), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});

const ridge = { id: '8', name: 'Ridge Gourd', localName: null };
const coriander = { id: '6', name: 'Coriander', localName: null };
const napier = { id: '7', name: 'Napier', localName: null };

const checks: PlantingChecks = {
  unlogged: [{ crop: ridge, lastHarvest: '2026-12-04' }],
  check: [
    { id: '20', crop: napier, zone: null, sowDate: '2026-05-01', lastHarvest: null, reason: 'NO_HARVEST' },
    { id: '21', crop: coriander, zone: { id: '10', name: 'Vegetable Beds' }, sowDate: '2026-09-26', lastHarvest: '2026-11-07', reason: 'HARVESTS_STOPPED' },
  ],
};

// Rows show this year's days without the year: keep "today" in 2026.
beforeEach(() => pinToday());
afterEach(() => jest.useRealTimers());

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(recordsState, { can: { sales: true, plantings: true, fixEntries: true, trees: true }, data: base() });
});

test('one compact row each, with one small action', async () => {
  const user = userEvent.setup();
  await render(<PlantingChecksCard checks={checks} />);
  expect(screen.getByText('Ridge Gourd')).toBeOnTheScreen();
  expect(screen.getByText('Harvested 4 Dec · not logged')).toBeOnTheScreen();
  expect(screen.getByText('Napier')).toBeOnTheScreen();
  expect(screen.getByText('Sown 1 May · no harvest yet')).toBeOnTheScreen();
  expect(screen.getByText('Coriander · Vegetable Beds')).toBeOnTheScreen();
  expect(screen.getByText('Last harvest 7 Nov')).toBeOnTheScreen();
  expect(screen.queryByText(/See all/)).toBeNull();

  await user.press(screen.getByTestId('add-planting-8'));
  expect(router.push).toHaveBeenLastCalledWith('/plantings?add=1&crop=8');
  // The whole row does the same.
  await user.press(screen.getByTestId('planting-check-u8'));
  expect(router.push).toHaveBeenCalledTimes(2);

  // "Growing?" opens a small sheet: optional photo, Still growing / Finished.
  await user.press(screen.getByTestId('check-planting-20'));
  expect(screen.getByText('Napier: still growing?')).toBeOnTheScreen();
  expect(screen.getByText('Sown 1 May · no harvest yet. A photo is optional.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Napier finished' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'planting', id: '20', body: { status: 'FINISHED' } });
  expect(screen.queryByText('Napier')).toBeNull();
  expect(screen.queryByTestId('edit-sheet')).toBeNull();

  // Tapping the row opens it too; a photo goes with the answer.
  await user.press(screen.getByTestId('planting-check-c21'));
  expect(screen.getByText('Vegetable Beds · Last harvest 7 Nov. A photo is optional.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Add photo' }));
  await user.press(screen.getByTestId('take-photo'));
  await user.press(screen.getByRole('button', { name: 'Coriander still growing' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({
    type: 'update', kind: 'planting', id: '21', body: { stillGrowing: true }, photos: [expect.objectContaining({ uri: 'file://bed.jpg' })],
  });
  expect(screen.queryByText('Coriander · Vegetable Beds')).toBeNull();
});

test('closing the sheet answers nothing', async () => {
  const user = userEvent.setup();
  await render(<PlantingChecksCard checks={checks} />);
  await user.press(screen.getByTestId('check-planting-20'));
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  expect(screen.queryByTestId('edit-sheet')).toBeNull();
  expect(recordsState.change).not.toHaveBeenCalled();
  expect(screen.getByText('Napier')).toBeOnTheScreen();
});

test('shows a few, then a link to the rest', async () => {
  const many: PlantingChecks = {
    unlogged: checks.unlogged,
    check: [1, 2, 3, 4].map((n) => ({ ...checks.check[1], id: String(30 + n), crop: { ...coriander, name: `Crop ${n}` } })),
  };
  await render(<PlantingChecksCard checks={many} />);
  expect(screen.getAllByText(/Last harvest|not logged/)).toHaveLength(CHECKS_SHOWN);
  await userEvent.press(screen.getByText('See all (5)'));
  expect(router.push).toHaveBeenLastCalledWith('/plantings');
});

test('nothing to show, or a role that cannot fix plantings: no card', async () => {
  const { rerender } = await render(<PlantingChecksCard checks={{ unlogged: [], check: [] }} />);
  expect(screen.queryByTestId('planting-checks')).toBeNull();
  recordsState.can = { ...recordsState.can, fixEntries: false };
  await rerender(<PlantingChecksCard checks={checks} />);
  expect(screen.queryByTestId('planting-checks')).toBeNull();
});

test('leaves out what the phone already changed since Today came', () => {
  const local = [
    planting({ id: '20', status: 'FINISHED' }),
    planting({ id: '99', crop: { ...ridge }, status: null }),
  ];
  expect(checkRows(checks, local, new Set(['21']))).toEqual([]);
  // A planting marked finished doesn't count as growing for its crop.
  expect(checkRows(checks, [planting({ id: '99', crop: { ...ridge }, status: 'FINISHED' })], new Set()).map((r) => r.key)).toEqual(['u8', 'c20', 'c21']);
  // A stopped planting with no last harvest date reads as never harvested.
  const odd: PlantingChecks = { unlogged: [], check: [{ ...checks.check[1], lastHarvest: null }] };
  expect(checkRows(odd, [], new Set())[0].sub).toBe('Sown 26 Sep · no harvest yet');
});
