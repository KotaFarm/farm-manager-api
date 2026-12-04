import { render, screen, userEvent } from '@testing-library/react-native';
import OwnerAddWorkScreen from '../../src/app/owner-add-work';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ pickPhoto: jest.fn(), pickFromGallery: jest.fn() }));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-11-29' }));
jest.mock('../../src/lib/harvest', () => ({ ...jest.requireActual('../../src/lib/harvest'), yesterdayISO: () => '2026-11-28' }));
jest.mock('../../src/components/records', () => ({
  ...jest.requireActual('../../src/components/records'),
  // The real date picker needs the real clock; this one just offers "the day before".
  DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => {
    const { Text } = jest.requireActual('react-native');
    return (
      <Text accessibilityRole="button" onPress={() => onChange('2026-11-28')}>
        {`day ${value}`}
      </Text>
    );
  },
}));

const catalog = {
  zones: [{ id: '7', name: 'Okra Field', crop: null }],
  activityTypes: [{ id: '2', name: 'Weeding', localName: 'निराई', icon: 'weeding' }],
};
const mockData = {
  catalog: catalog as typeof catalog | null,
  workers: [{ id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false }],
  last: null as unknown,
  error: null as string | null,
  offline: false,
  refresh: jest.fn(),
  add: jest.fn(),
};
jest.mock('../../src/lib/useOwnerWork', () => ({ useOwnerWork: () => mockData }));

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { catalog, last: null, error: null, offline: false });
  mockData.add.mockResolvedValue(null);
  router.canGoBack.mockReturnValue(true);
});

test('signed out: back to the start', async () => {
  ownerState.farm = null;
  await render(<OwnerAddWorkScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('the same one screen in English, with who did it and which day; sent for that worker', async () => {
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  expect(screen.getByTestId('mode-badge')).toBeOnTheScreen();
  expect(screen.queryByText(/क्या/)).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  expect(screen.getByText('People')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'day 2026-11-29' }));
  await user.press(screen.getByText('Ramesh'));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenCalledWith(
    { lines: [{ activityTypeId: '2', zoneId: '7', workerCount: 1, hoursEach: 2 }], note: '', photos: [], label: 'Weeding · Okra Field' },
    '2026-11-28',
    'w1',
  );
  expect(router.back).toHaveBeenCalled();
});

test('their own entry by default; a refusal stays on the screen; tapping "Me" keeps it', async () => {
  mockData.add.mockResolvedValueOnce('Unknown zone');
  router.canGoBack.mockReturnValue(false);
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.press(screen.getByRole('link', { name: 'Note' }));
  expect(screen.getByPlaceholderText('Anything to remember?')).toBeOnTheScreen();
  await user.type(screen.getByLabelText('Note'), 'Fence fixed');
  await user.press(screen.getByText('Me'));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenLastCalledWith({ lines: [], note: 'Fence fixed', photos: [] }, '2026-11-29', null);
  expect(screen.getByText('Unknown zone')).toBeOnTheScreen();
  expect(router.replace).not.toHaveBeenCalled();
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(router.replace).toHaveBeenCalledWith('/owner');
});

test('no worker list: still Me or Other; "Same as" in English', async () => {
  Object.assign(mockData, { workers: [], last: { date: '2026-11-28', lines: [{ activityTypeId: '2', workerCount: 1, hoursEach: 1 }] } });
  await render(<OwnerAddWorkScreen />);
  expect(screen.getByText('Same as yesterday')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('same-as-last'));
  expect(screen.getByText('Other')).toBeOnTheScreen();
  expect(screen.queryByText('Ramesh')).not.toBeOnTheScreen();
  mockData.workers = [{ id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false }];
});

test('"Other": a temporary hire by the name typed, or "Temp worker" when left empty', async () => {
  mockData.add.mockResolvedValueOnce('Try again');
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  expect(screen.queryByLabelText('Name (optional)')).not.toBeOnTheScreen();
  await user.press(screen.getByText('Other'));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenLastCalledWith(expect.anything(), '2026-11-29', { otherWorker: 'Temp worker' });
  expect(await screen.findByText('Try again')).toBeOnTheScreen();
  await user.type(screen.getByLabelText('Name (optional)'), ' Suresh ');
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenLastCalledWith(expect.anything(), '2026-11-29', { otherWorker: 'Suresh' });
});

test('loading, offline and errors before the work types arrive', async () => {
  Object.assign(mockData, { catalog: null });
  const user = userEvent.setup();
  const r = await render(<OwnerAddWorkScreen />);
  expect(screen.getByText('Add work')).toBeOnTheScreen();
  Object.assign(mockData, { offline: true });
  await r.rerender(<OwnerAddWorkScreen />);
  await user.press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalledTimes(1);
  Object.assign(mockData, { offline: false, error: 'Not allowed' });
  await r.rerender(<OwnerAddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(mockData.refresh).toHaveBeenCalledTimes(2);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});
