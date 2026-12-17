import { render, screen, userEvent } from '@testing-library/react-native';
import FarmProfileScreen from '../../src/app/farm-profile';
import ZonesScreen from '../../src/app/fields';
import WorkTypesScreen from '../../src/app/work-types';
import NewFarmScreen from '../../src/app/new-farm';
import { api } from '../../src/lib/api';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { FarmAsset, FarmProfile, ManagedActivityType, ManagedZone } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => ({ ...require('../mocks/owner'), NOT_AN_OWNER: 'Not in a farm yet.' }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { createFarm: jest.fn(), farmSignup: jest.fn(async () => ({ open: true })) },
}));

const mockData: {
  profile: FarmProfile | null;
  zones: ManagedZone[] | null;
  types: ManagedActivityType[] | null;
  assets: FarmAsset[] | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  saveProfile: jest.Mock;
  addZone: jest.Mock;
  updateZone: jest.Mock;
  fillZoneHindi: jest.Mock;
  addType: jest.Mock;
  updateType: jest.Mock;
} = {
  profile: null,
  zones: null,
  types: null,
  assets: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
  saveProfile: jest.fn(),
  addZone: jest.fn(),
  updateZone: jest.fn(),
  fillZoneHindi: jest.fn(),
  addType: jest.fn(),
  updateType: jest.fn(),
};
jest.mock('../../src/lib/useFarmSetup', () => ({ ...jest.requireActual('../../src/lib/useFarmSetup'), useFarmSetup: () => mockData }));

const profile: FarmProfile = {
  id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', timezone: 'Asia/Kolkata',
  area: 4, areaUnit: 'acre', place: 'Kota', state: null, country: null, latitude: null, longitude: null,
};
const orchard: ManagedZone = { id: '3', name: 'Orchard', crop: null, active: true, area: 1.5 };
const beds: ManagedZone = { id: '5', name: 'Old Beds', crop: null, active: false, area: null };
const weeding: ManagedActivityType = { id: '4', name: 'Weeding', localName: 'निराई', icon: 'weeding', active: true };
const misc: ManagedActivityType = { id: '6', name: 'Misc', localName: null, icon: null, active: false };
const createFarm = api.createFarm as jest.Mock;
const farmSignup = api.farmSignup as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { profile, zones: [orchard, beds], types: [weeding, misc], assets: null, error: null, offline: false });
  for (const f of [mockData.saveProfile, mockData.addZone, mockData.updateZone, mockData.addType, mockData.updateType]) f.mockResolvedValue(null);
});

describe.each([
  ['Farm profile', FarmProfileScreen],
  ['Zones', ZonesScreen],
  ['Work types', WorkTypesScreen],
])('%s', (title, Screen) => {
  test('waits for the sign-in, goes to the start screen when signed out, and Back goes to More', async () => {
    ownerState.ready = false;
    const first = await render(<Screen />);
    expect(first.toJSON()).toBeNull();
    await first.unmount();
    ownerState.ready = true;
    ownerState.farm = null;
    const second = await render(<Screen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    await second.unmount();
    ownerState.farm = ownerFarm;
    const user = userEvent.setup();
    await render(<Screen />);
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/more');
  });

  test('loading, no signal and errors', async () => {
    Object.assign(mockData, { profile: null, zones: null, types: null });
    const r = await render(<Screen />);
    mockData.offline = true;
    await r.rerender(<Screen />);
    await userEvent.setup().press(screen.getByText(/Offline/));
    expect(mockData.refresh).toHaveBeenCalled();
    Object.assign(mockData, { offline: false, error: 'Not allowed' });
    await r.rerender(<Screen />);
    expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  });
});

test.each([
  ['Zones', ZonesScreen, 'new-zone', 'Orchard, 1.5 acres'],
  ['Work types', WorkTypesScreen, 'new-type', 'Weeding, निराई'],
])('%s: the add and edit sheets close', async (_title, Screen, addId, row) => {
  const user = userEvent.setup();
  await render(<Screen />);
  await user.press(screen.getByTestId(addId));
  await user.press(screen.getAllByRole('button', { name: 'Close form' })[0]);
  expect(screen.getByTestId(addId)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: row }));
  for (const b of screen.getAllByRole('button', { name: 'Close form' })) await user.press(b);
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

describe('Farm profile', () => {
  test('shows the profile and saves changes, renaming the farm everywhere', async () => {
    const user = userEvent.setup();
    await render(<FarmProfileScreen />);
    expect(screen.getByLabelText('Farm area')).toHaveDisplayValue('4');
    expect(screen.getByText('Short name: kovana · Time zone: Asia/Kolkata')).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Farm name'));
    await user.type(screen.getByLabelText('Farm name'), 'Kovana Farm');
    await user.clear(screen.getByLabelText('Farm area'));
    await user.type(screen.getByLabelText('Farm area'), '2,5');
    await user.press(screen.getByRole('tab', { name: 'Hectares' }));
    await user.type(screen.getByLabelText('State'), 'Rajasthan');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.saveProfile).toHaveBeenCalledWith({ name: 'Kovana Farm', area: 2.5, areaUnit: 'hectare', place: 'Kota', state: 'Rajasthan' });
    expect(ownerState.adopt).toHaveBeenCalledWith({ ...ownerFarm, name: 'Kovana Farm' });
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();
  });

  test('a blank profile, a bad area and a refusal', async () => {
    mockData.profile = { ...profile, area: null, areaUnit: null, place: null };
    mockData.saveProfile.mockResolvedValueOnce('Your role can’t do this.');
    const user = userEvent.setup();
    await render(<FarmProfileScreen />);
    await user.type(screen.getByLabelText('Farm area'), 'lots');
    expect(screen.getByText('Type the area as a number, e.g. 4.5')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Farm area'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.saveProfile).toHaveBeenCalledWith({ name: 'Kovana Natural Farm', area: null, areaUnit: 'acre', place: null, state: null });
    expect(await screen.findByText('Your role can’t do this.')).toBeOnTheScreen();
    expect(ownerState.adopt).not.toHaveBeenCalled();
  });

  test('links to the farm’s zones, infrastructure, work types and documents, with counts', async () => {
    mockData.assets = [{ id: '7', kind: 'tubewell', name: 'Tubewell 1', active: true } as FarmAsset];
    const user = userEvent.setup();
    await render(<FarmProfileScreen />);
    expect(screen.getByText('This farm')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Zones, 1 zone' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Infrastructure, 1 item' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Work types, 1 work type' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Documents, Land records, leases, certificates' }));
    expect(router.push).toHaveBeenCalledWith('/documents');
    await user.press(screen.getByTestId('open-fields'));
    expect(router.push).toHaveBeenCalledWith('/fields');
    mockData.zones = [orchard, orchard].map((z, i) => ({ ...z, id: String(i) }));
    mockData.assets = null;
    await render(<FarmProfileScreen />);
    expect(screen.getByRole('button', { name: 'Zones, 2 zones' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Infrastructure, No items yet' })).toBeOnTheScreen();
  });

  test('read only without setup:write', async () => {
    ownerState.farm = managerFarm;
    await render(<FarmProfileScreen />);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('Zones', () => {
  test('lists zones with their size and description; hidden ones apart', async () => {
    mockData.profile = null;
    mockData.zones = [{ ...orchard, description: 'Fruit trees' }, beds];
    await render(<ZonesScreen />);
    expect(screen.getByText('Zones (1)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Orchard, 1.5 acres · Fruit trees' })).toBeOnTheScreen();
    mockData.zones = [orchard, beds];
    await render(<ZonesScreen />);
    expect(screen.getByRole('button', { name: 'Orchard, 1.5 acres' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Old Beds, No details yet' })).toBeOnTheScreen();
    mockData.zones = [];
    await render(<ZonesScreen />);
    expect(screen.getByText('No zones yet. Tap “+ Zone”, e.g. Native forest or Food forest.')).toBeOnTheScreen();
  });

  test('shows each zone\'s Hindi name; types one; fills in the missing ones at once', async () => {
    mockData.zones = [{ ...orchard, localName: 'बाग़' }, { ...orchard, id: '4', name: 'Okra Field' }, beds];
    const user = userEvent.setup();
    await render(<ZonesScreen />);
    expect(screen.getByRole('button', { name: 'Orchard · बाग़, 1.5 acres' })).toBeOnTheScreen();
    mockData.fillZoneHindi.mockResolvedValueOnce('The form helper is off for this farm.');
    await user.press(screen.getByRole('button', { name: 'Fill in Hindi names (1)' }));
    expect(await screen.findByText('The form helper is off for this farm.')).toBeOnTheScreen();
    mockData.fillZoneHindi.mockResolvedValueOnce(null);
    await user.press(screen.getByRole('button', { name: 'Fill in Hindi names (1)' }));
    expect(await screen.findByText('Hindi names added. Tap a zone to change its Hindi name.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Orchard · बाग़, 1.5 acres' }));
    expect(screen.getByLabelText('Zone Hindi name')).toHaveDisplayValue('बाग़');
    await user.clear(screen.getByLabelText('Zone Hindi name'));
    await user.type(screen.getByLabelText('Zone Hindi name'), ' फल बाग़ ');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.updateZone).toHaveBeenLastCalledWith('3', { name: 'Orchard', localName: 'फल बाग़', description: '', area: 1.5 });
    // All named: no button.
    mockData.zones = [{ ...orchard, localName: 'बाग़' }];
    await render(<ZonesScreen />);
    expect(screen.queryByTestId('fill-hindi')).not.toBeOnTheScreen();
  });

  test('adds a zone with its description and size, in the farm unit', async () => {
    mockData.profile = { ...profile, areaUnit: 'hectare' };
    const user = userEvent.setup();
    await render(<ZonesScreen />);
    await user.press(screen.getByTestId('new-zone'));
    expect(screen.getAllByText('Size in hectares (optional)').length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Zone name'), ' Beds ');
    await user.type(screen.getByLabelText('Zone description'), ' Raised beds ');
    await user.type(screen.getByLabelText('Zone size'), 'x');
    expect(screen.getByText('Type the size as a number, e.g. 1.5')).toBeOnTheScreen();
    await user.clear(screen.getByLabelText('Zone size'));
    await user.type(screen.getByLabelText('Zone size'), '0.5');
    mockData.addZone.mockResolvedValueOnce('A zone with this name already exists');
    await user.press(screen.getByRole('button', { name: 'Add zone' }));
    expect(await screen.findByText('A zone with this name already exists')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Add zone' }));
    expect(mockData.addZone).toHaveBeenLastCalledWith({ name: 'Beds', localName: '', description: 'Raised beds', area: 0.5 });
    expect(await screen.findByText('Beds added.')).toBeOnTheScreen();
  });

  test('renames, hides and shows a zone again', async () => {
    const user = userEvent.setup();
    await render(<ZonesScreen />);
    await user.press(screen.getByRole('button', { name: 'Orchard, 1.5 acres' }));
    expect(screen.getByLabelText('Zone size')).toHaveDisplayValue('1.5');
    await user.type(screen.getByLabelText('Zone name'), ' North');
    mockData.updateZone.mockResolvedValueOnce('A zone with this name already exists');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('A zone with this name already exists')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.updateZone).toHaveBeenLastCalledWith('3', { name: 'Orchard North', localName: '', description: '', area: 1.5 });
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Orchard, 1.5 acres' }));
    await user.press(screen.getByRole('button', { name: 'Hide zone' }));
    expect(mockData.updateZone).toHaveBeenLastCalledWith('3', { active: false });
    expect(await screen.findByText('Orchard hidden. Old entries keep it.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Old Beds, No details yet' }));
    mockData.updateZone.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Show again' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Old Beds, No details yet' }));
    await user.press(screen.getByRole('button', { name: 'Show again' }));
    expect(await screen.findByText('Old Beds is back on the lists.')).toBeOnTheScreen();
  });
});

describe('Work types', () => {
  test('lists work types with Hindi names; hidden ones apart; empty', async () => {
    await render(<WorkTypesScreen />);
    expect(screen.getByText('Work types (1)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Weeding, निराई' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Misc, No Hindi name' })).toBeOnTheScreen();
    mockData.types = [];
    await render(<WorkTypesScreen />);
    expect(screen.getByText('No work types yet. Tap “+ Work type”.')).toBeOnTheScreen();
  });

  test('adds, renames, hides and shows again', async () => {
    const user = userEvent.setup();
    await render(<WorkTypesScreen />);
    await user.press(screen.getByTestId('new-type'));
    await user.type(screen.getByLabelText('Work type name'), 'Mulching');
    await user.type(screen.getByLabelText('Hindi name'), 'मल्चिंग');
    mockData.addType.mockResolvedValueOnce('A activity type with this name already exists');
    await user.press(screen.getByRole('button', { name: 'Add work type' }));
    expect(await screen.findByText('A activity type with this name already exists')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Add work type' }));
    expect(mockData.addType).toHaveBeenLastCalledWith({ name: 'Mulching', localName: 'मल्चिंग' });
    expect(await screen.findByText('Mulching added.')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Weeding, निराई' }));
    mockData.updateType.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockData.updateType).toHaveBeenLastCalledWith('4', { name: 'Weeding', localName: 'निराई' });
    await user.press(screen.getByRole('button', { name: 'Weeding, निराई' }));
    await user.press(screen.getByRole('button', { name: 'Hide work type' }));
    expect(mockData.updateType).toHaveBeenLastCalledWith('4', { active: false });
    expect(await screen.findByText('Weeding hidden. Old entries keep it.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Misc, No Hindi name' }));
    await user.press(screen.getByRole('button', { name: 'Show again' }));
    expect(await screen.findByText('Misc is back on Add work.')).toBeOnTheScreen();
  });
});

describe('Set up a new farm', () => {
  beforeEach(() => {
    ownerState.farm = null;
  });

  test('waits for the sign-in; someone already in a farm goes to Today', async () => {
    ownerState.ready = false;
    const first = await render(<NewFarmScreen />);
    expect(first.toJSON()).toBeNull();
    await first.unmount();
    ownerState.ready = true;
    ownerState.farm = ownerFarm;
    await render(<NewFarmScreen />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
  });

  test('makes the farm with its fields and crops, then opens it', async () => {
    const made = { ...ownerFarm, id: 'f9', name: 'Green Acres' };
    createFarm.mockResolvedValueOnce(made);
    const user = userEvent.setup();
    await render(<NewFarmScreen />);
    expect(screen.getByText('Not in a farm yet.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Create my farm' })).toBeDisabled();
    await user.type(screen.getByLabelText('Farm name'), ' Green Acres ');
    await user.type(screen.getByLabelText('Farm area'), '4');
    await user.press(screen.getByRole('tab', { name: 'Hectares' }));
    await user.type(screen.getByLabelText('Place'), 'Kota');
    await user.type(screen.getByLabelText('Zones'), 'Orchard\nBeds');
    await user.type(screen.getByLabelText('Crops'), 'Okra, Tomato');
    await user.press(screen.getByRole('button', { name: 'Create my farm' }));
    expect(createFarm).toHaveBeenCalledWith('gtok', {
      name: 'Green Acres',
      area: 4,
      areaUnit: 'hectare',
      place: 'Kota',
      state: null,
      fields: ['Orchard', 'Beds'],
      crops: ['Okra', 'Tomato'],
    });
    expect(ownerState.adopt).toHaveBeenCalledWith(made);
    expect(router.replace).toHaveBeenCalledWith('/owner');
  });

  test('without an area sends none; a refusal is shown; a bad area blocks', async () => {
    createFarm.mockRejectedValueOnce(new Error('You have already set up 3 farms.'));
    const user = userEvent.setup();
    await render(<NewFarmScreen />);
    await user.type(screen.getByLabelText('Farm name'), 'B');
    await user.type(screen.getByLabelText('State'), 'Goa');
    await user.press(screen.getByRole('button', { name: 'Create my farm' }));
    expect(createFarm).toHaveBeenCalledWith('gtok', { name: 'B', place: null, state: 'Goa', fields: [], crops: [] });
    expect(await screen.findByText('You have already set up 3 farms.')).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Farm area'), '?');
    expect(screen.getByRole('button', { name: 'Create my farm' })).toBeDisabled();
  });

  test('new farms closed on the server: only how to get in, and Back to sign in', async () => {
    farmSignup.mockResolvedValueOnce({ open: false });
    const user = userEvent.setup();
    await render(<NewFarmScreen />);
    expect(await screen.findByText(/isn't part of a farm yet/)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Farm name')).toBeNull();
    expect(farmSignup).toHaveBeenCalledWith('gtok');
    await user.press(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(ownerState.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(ownerState.signOut).toHaveBeenCalledTimes(2);
  });

  test("can't ask the server: shows the form (the server still decides)", async () => {
    farmSignup.mockRejectedValueOnce(new Error('No internet connection'));
    await render(<NewFarmScreen />);
    expect(await screen.findByLabelText('Farm name')).toBeOnTheScreen();
  });

  test('checking first; leaving before the answer is fine', async () => {
    let answer: (v: { open: boolean }) => void = () => undefined;
    farmSignup.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const view = await render(<NewFarmScreen />);
    expect(screen.getByText('Checking…')).toBeOnTheScreen();
    await view.unmount();
    answer({ open: true });
  });

  test('Not now (or Back) signs out and goes to the start screen', async () => {
    const user = userEvent.setup();
    await render(<NewFarmScreen />);
    await user.press(screen.getByRole('button', { name: 'Not now' }));
    expect(ownerState.signOut).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(ownerState.signOut).toHaveBeenCalledTimes(2);
  });
});
