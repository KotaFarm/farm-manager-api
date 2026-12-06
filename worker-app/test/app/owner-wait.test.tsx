import { render, screen } from '@testing-library/react-native';
import OwnerAddHarvestScreen from '../../src/app/owner-add-harvest';
import OwnerAddWorkScreen from '../../src/app/owner-add-work';
import OwnerHomeScreen from '../../src/app/owner';
import PeopleScreen from '../../src/app/people';
import ReportsScreen from '../../src/app/reports';
import MoreScreen from '../../src/app/more';
import WorkersScreen from '../../src/app/workers';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/useHarvestPhotoReader', () => ({ useHarvestPhotoReader: () => null }));
jest.mock('../../src/lib/useWorkTeller', () => ({ useWorkTeller: () => null }));
jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
jest.mock('../../src/lib/useToday', () => ({ useToday: () => null }));
jest.mock('../../src/lib/useHarvests', () => ({ useHarvests: () => ({ crops: null, error: null, refresh: jest.fn(), add: jest.fn() }) }));
jest.mock('../../src/lib/useOwnerWork', () => ({ useOwnerWork: () => ({ catalog: null, workers: [], last: null, error: null, offline: false, refresh: jest.fn(), add: jest.fn() }) }));
jest.mock('../../src/lib/useWorkers', () => ({ ...jest.requireActual('../../src/lib/useWorkers'), useWorkers: () => ({ workers: null, joinCode: null, error: null, offline: false, refresh: jest.fn() }) }));
jest.mock('../../src/lib/usePeople', () => ({ ...jest.requireActual('../../src/lib/usePeople'), usePeople: () => ({ people: null, error: null, offline: false, refresh: jest.fn() }) }));
jest.mock('../../src/lib/useLabourReport', () => ({ ...jest.requireActual('../../src/lib/useLabourReport'), useLabourReport: () => ({ report: null, error: null, offline: false, refresh: jest.fn() }) }));

afterEach(() => {
  ownerState.ready = true;
});

// A reload lands straight on these screens: while the saved sign-in is still loading they show nothing, instead of sending the owner away.
test.each([
  ['Today', OwnerHomeScreen],
  ['Add harvest', OwnerAddHarvestScreen],
  ['Add work', OwnerAddWorkScreen],
  ['People', PeopleScreen],
  ['Hours', ReportsScreen],
  ['More', MoreScreen],
  ['Workers', WorkersScreen],
])('%s waits for the saved sign-in', async (_name, Screen) => {
  ownerState.ready = false;
  ownerState.farm = null;
  await render(<Screen />);
  expect(screen.queryByText(/^redirect:/)).not.toBeOnTheScreen();
  ownerState.farm = ownerFarm;
});
