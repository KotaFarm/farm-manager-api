import { render, screen, userEvent } from '@testing-library/react-native';
import ForestScreen from '../../src/app/forest/[id]';
import TreesScreen from '../../src/app/trees';
import type { ZonePlant } from '../../src/lib/types';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base } from '../lib/records/fixtures';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
const mockPlants: { plants: ZonePlant[] | null; offline: boolean; refresh: jest.Mock } = { plants: null, offline: false, refresh: jest.fn() };
jest.mock('../../src/lib/useZonePlants', () => ({ ...jest.requireActual('../../src/lib/useZonePlants'), useZonePlants: () => mockPlants }));

const zone = { id: '19', name: 'Miyawaki Forest', description: 'Dense native forest, planted close together.' };
const plant = (over: Partial<ZonePlant> = {}): ZonePlant => ({
  id: '1', zoneId: '19', zone, name: 'Khair', localName: 'खैर', englishName: 'Cutch tree', scientificName: 'Senegalia catechu',
  count: 42, layer: 'tree', heightM: 10, growth: 'medium', uses: 'Kattha, fodder', about: 'Thorny tree.', plantedOn: '2026-10-25', source: 'RJP nursery',
  ...over,
});
const khair = plant();
const arjun = plant({ id: '2', name: 'Arjun', localName: 'अर्जुन', englishName: 'Arjun', scientificName: 'Terminalia arjuna', count: 16, layer: 'canopy', uses: 'Heart medicine', about: null, plantedOn: null, source: null });
const pisangan = plant({ id: '3', name: 'Pisangan', localName: null, englishName: null, scientificName: null, count: null, layer: null, heightM: null, growth: null, uses: null, about: null });

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = { ...ownerFarm, role: 'owner' };
  Object.assign(recordsState, { ready: true, can: { sales: true, plantings: true, fixEntries: true, trees: true }, pending: new Set(), errors: new Map(), ops: [], data: base() });
  Object.assign(mockPlants, { plants: [khair, arjun, pisangan], offline: false });
  for (const k of Object.keys(params)) delete params[k];
  params.id = '19';
});

describe('a planted forest', () => {
  test('waits for sign-in, needs one, and needs to see the field', async () => {
    ownerState.ready = false;
    const { rerender } = await render(<ForestScreen />);
    expect(screen.queryByText('Miyawaki Forest')).toBeNull();
    ownerState.ready = true;
    ownerState.farm = null;
    await rerender(<ForestScreen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    ownerState.farm = { ...ownerFarm, role: 'office' };
    await rerender(<ForestScreen />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
  });

  test('species by layer, tallest first; tap one for its facts; search', async () => {
    const user = userEvent.setup();
    await render(<ForestScreen />);
    expect(screen.getByText('Miyawaki Forest')).toBeOnTheScreen();
    expect(screen.getByText('Dense native forest, planted close together.')).toBeOnTheScreen();
    expect(screen.getByText(/3 kinds · 58 saplings · planted/)).toBeOnTheScreen();
    for (const h of ['Tall trees (top layer) (1)', 'Trees (1)', 'Not identified yet (1)']) expect(screen.getByText(h)).toBeOnTheScreen();
    expect(screen.getByText('खैर · Khair')).toBeOnTheScreen();
    expect(screen.getByText('Not identified yet')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Khair, 42 planted' }));
    expect(screen.getByText('Thorny tree.')).toBeOnTheScreen();
    expect(screen.getByText(/Grows to about 10 m · Medium growing/)).toBeOnTheScreen();
    expect(screen.getByText(/Kattha, fodder/)).toBeOnTheScreen();
    expect(screen.getByText(/42 · .* · RJP nursery/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Khair, 42 planted' }));
    expect(screen.queryByText('Thorny tree.')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Arjun, 16 planted' }));
    expect(screen.getByText(/Heart medicine/)).toBeOnTheScreen();
    expect(screen.getByText('16')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Pisangan, 0 planted' }));
    await user.type(screen.getByPlaceholderText(/Find a plant/), 'heart');
    expect(screen.queryByText('खैर · Khair')).toBeNull();
    expect(screen.getByText('अर्जुन · Arjun')).toBeOnTheScreen();
    await user.clear(screen.getByPlaceholderText(/Find a plant/));
    await user.type(screen.getByPlaceholderText(/Find a plant/), 'zzz');
    expect(screen.getByText('No plant matches.')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('Back'));
    expect(router.back).toHaveBeenCalled();
  });

  test('no description or date; loading, offline and an empty zone', async () => {
    Object.assign(mockPlants, { plants: [plant({ zone: { ...zone, description: null }, plantedOn: null })] });
    const { rerender } = await render(<ForestScreen />);
    expect(screen.getAllByText(/^1 kind · 42 saplings$/).length).toBeGreaterThan(0);
    Object.assign(mockPlants, { plants: null, offline: true });
    await rerender(<ForestScreen />);
    expect(screen.getByText('Loading…')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByTestId('offline-line'));
    await screen.getByTestId('forest-scroll').props.refreshControl.props.onRefresh();
    expect(mockPlants.refresh).toHaveBeenCalledTimes(2);
    Object.assign(mockPlants, { plants: [], offline: false });
    router.canGoBack.mockReturnValueOnce(false);
    await rerender(<ForestScreen />);
    expect(screen.getByText('Nothing is listed as planted here.')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByLabelText('Back'));
    expect(router.replace).toHaveBeenCalledWith('/trees');
  });
});

describe('Trees: planted forests', () => {
  test('one card per forest opens it; pull down refreshes it too', async () => {
    await render(<TreesScreen />);
    expect(screen.getByText(/3 kinds · 58 saplings · planted/)).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Miyawaki Forest: what was planted' }));
    expect(router.push).toHaveBeenCalledWith('/forest/19');
    Object.assign(mockPlants, { plants: [plant({ plantedOn: null })] });
    await render(<TreesScreen />);
    expect(screen.getByText('1 kind · 42 saplings')).toBeOnTheScreen();
    const scroll = screen.getByTestId('records-scroll');
    await scroll.props.refreshControl.props.onRefresh();
    expect(mockPlants.refresh).toHaveBeenCalled();
    expect(recordsState.refresh).toHaveBeenCalled();
  });
});
