import { act, render, screen, userEvent } from '@testing-library/react-native';
import OwnerAddWorkScreen from '../../src/app/owner-add-work';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return ({ pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) });
});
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
const mockTell = { fn: null as jest.Mock | null };
jest.mock('../../src/lib/useWorkTeller', () => ({ useWorkTeller: () => mockTell.fn }));

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { catalog, last: null, error: null, offline: false });
  mockData.add.mockResolvedValue(null);
  router.canGoBack.mockReturnValue(true);
  mockTell.fn = null;
});

test('signed out: back to the start', async () => {
  ownerState.farm = null;
  await render(<OwnerAddWorkScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('the same one screen in English, with who did it and which day; sent for that worker', async () => {
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  expect(screen.queryByTestId('mode-badge')).toBeNull(); // an Owner has no role chip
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
  await user.press(screen.getByRole('button', { name: /Try again/ }));
  expect(mockData.refresh).toHaveBeenCalledTimes(2);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});

const read = (over: object = {}) => ({
  date: '2026-11-28',
  workerId: 'w1',
  otherWorker: null,
  note: 'Pipe leaking',
  lines: [
    { activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 4 },
    { activityTypeId: '2', zoneId: null, workerCount: 1, hoursEach: 1 },
    { activityTypeId: '99', zoneId: '7', workerCount: 1, hoursEach: 1 },
  ],
  ...over,
});

test('"Tell the app" is shown only when the farm has the form help on', async () => {
  await render(<OwnerAddWorkScreen />);
  expect(screen.queryByTestId('tell-box')).not.toBeOnTheScreen();
});

test('"Tell the app" fills the work, the day, who and a note; the person checks and saves', async () => {
  mockTell.fn = jest.fn().mockResolvedValue(read());
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByText('Say or type what was done first.')).toBeOnTheScreen();
  expect(mockTell.fn).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText('Tell the app'), 'Ramesh aur 2 log kal bhindi me 4 ghante nirai');
  await user.press(screen.getByTestId('tell-fill'));
  expect(mockTell.fn).toHaveBeenCalledWith('Ramesh aur 2 log kal bhindi me 4 ghante nirai');
  // The unknown work type is left out.
  expect(screen.getByTestId('tell-note')).toHaveTextContent(/Filled in: Weeding · Okra Field, Weeding\. Check it before saving\./);
  expect(screen.getByText('day 2026-11-28')).toBeOnTheScreen();
  expect(screen.getByLabelText('Note')).toHaveDisplayValue('Pipe leaking');
  // Asking again doesn't repeat the note.
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByLabelText('Note')).toHaveDisplayValue('Pipe leaking');
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenCalledWith(
    expect.objectContaining({
      lines: [
        { activityTypeId: '2', workerCount: 1, hoursEach: 1 },
        { activityTypeId: '2', zoneId: '7', workerCount: 3, hoursEach: 4 },
      ],
      note: 'Pipe leaking',
    }),
    '2026-11-28',
    'w1',
  );
});

test('"Tell the app": a temp hire by name; a typed note is kept', async () => {
  mockTell.fn = jest.fn().mockResolvedValue(read({ date: null, workerId: null, otherWorker: 'Sita', lines: [{ activityTypeId: '2', zoneId: '55', workerCount: 1, hoursEach: 2 }] }));
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.press(screen.getByRole('link', { name: 'Note' }));
  await user.type(screen.getByLabelText('Note'), 'Hot day');
  await user.type(screen.getByLabelText('Tell the app'), 'Sita ne nirai ki');
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByLabelText('Note')).toHaveDisplayValue('Hot day\nPipe leaking');
  expect(screen.getByLabelText('Name (optional)')).toHaveDisplayValue('Sita');
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).toHaveBeenCalledWith(
    expect.objectContaining({ lines: [{ activityTypeId: '2', zoneId: undefined, workerCount: 1, hoursEach: 2 }] }),
    '2026-11-29',
    { otherWorker: 'Sita' },
  );
});

test('"Tell the app": nothing usable, an unknown worker, or a message', async () => {
  mockTell.fn = jest.fn().mockResolvedValueOnce(read({ workerId: 'gone', note: null, lines: [] })).mockResolvedValueOnce('No signal to read that.');
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.type(screen.getByLabelText('Tell the app'), 'kuch kaam');
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByTestId('tell-note')).toHaveTextContent(/Couldn’t tell which work\. Pick it below\./);
  expect(screen.getByRole('link', { name: 'Note' })).toBeOnTheScreen();
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByTestId('tell-note')).toHaveTextContent(/No signal to read that\./);
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(mockData.add).not.toHaveBeenCalled();
});

test('"Tell the app" shows it is working until the answer comes', async () => {
  let answer!: (v: unknown) => void;
  mockTell.fn = jest.fn().mockReturnValue(new Promise((r) => (answer = r)));
  const user = userEvent.setup();
  await render(<OwnerAddWorkScreen />);
  await user.type(screen.getByLabelText('Tell the app'), 'nirai');
  await user.press(screen.getByTestId('tell-fill'));
  expect(screen.getByText('Filling in the form…')).toBeOnTheScreen();
  await act(async () => answer(read({ lines: [] })));
  expect(screen.queryByText('Filling in the form…')).not.toBeOnTheScreen();
});
