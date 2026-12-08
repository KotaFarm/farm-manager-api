import { render, screen, userEvent, within } from '@testing-library/react-native';
import WorkersScreen from '../../src/app/workers';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { JoinCode, ManagedWorker } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/share', () => ({ ...jest.requireActual('../../src/lib/share'), copyText: jest.fn(async () => true), shareOnWhatsApp: jest.fn(async () => undefined) }));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: {
  workers: ManagedWorker[] | null;
  joinCode: JoinCode | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  addWorker: jest.Mock;
  updateWorker: jest.Mock;
  newJoinCode: jest.Mock;
} = {
  workers: null,
  joinCode: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
  addWorker: jest.fn(),
  updateWorker: jest.fn(),
  newJoinCode: jest.fn(),
};
jest.mock('../../src/lib/useWorkers', () => ({
  ...jest.requireActual('../../src/lib/useWorkers'),
  useWorkers: () => mockData,
}));

const ramesh: ManagedWorker = {
  id: 'w1',
  name: 'Ramesh',
  active: true,
  lastLoginAt: '2026-11-30T10:00:00Z',
  locked: false,
  permissions: ['field:read'],
};
const sita: ManagedWorker = { id: 'w2', name: 'Sita', active: true, lastLoginAt: null, locked: true, permissions: [] };
const mohan: ManagedWorker = { id: 'w3', name: 'Mohan', active: false, lastLoginAt: null, locked: false };
const babu: ManagedWorker = { id: 'w4', name: 'Babu', active: true, lastLoginAt: null, locked: false, permissions: ['field:write'] };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.name = 'Gagan Mani';
  Object.assign(mockData, {
    workers: [ramesh, sita, mohan, babu],
    joinCode: { code: 'QWVW-P8YN', createdAt: '2026-12-01T00:00:00Z' },
    error: null,
    offline: false,
  });
  mockData.addWorker.mockResolvedValue(null);
  mockData.updateWorker.mockResolvedValue(null);
  mockData.newJoinCode.mockResolvedValue(null);
});

type User = ReturnType<typeof userEvent.setup>;
/** Open a worker's sheet by tapping their row. */
const open = async (user: User, name: string) => user.press(screen.getByRole('button', { name: new RegExp(`^${name}, `) }));
const close = async (user: User) => user.press(screen.getByRole('button', { name: 'Close form' }));
const openAdd = async (user: User) => user.press(screen.getByTestId('new-worker'));

test('signed out: back to the start screen', async () => {
  ownerState.farm = null;
  await render(<WorkersScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('shows the farm code and each worker with their status', async () => {
  await render(<WorkersScreen />);
  expect(screen.getByTestId('farm-code')).toHaveTextContent('QWVW-P8YN');
  expect(screen.getByText(/^Workers \(4\)/)).toBeOnTheScreen();
  // One slim row each: name, status, how they sign in; no buttons until tapped.
  expect(screen.getByText(/^Last login .* · PIN · limited$/)).toBeOnTheScreen();
  expect(screen.getByText('Locked for a while (wrong PINs) · PIN · limited')).toBeOnTheScreen();
  expect(screen.getByText('Turned off · PIN')).toBeOnTheScreen();
  expect(screen.getByText('Never logged in · PIN')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Reset PIN for Ramesh' })).not.toBeOnTheScreen();
});

test('shows owner mode, and Back goes to the More tab', async () => {
  await render(<WorkersScreen />);
  expect(screen.getByText('Workers')).toBeOnTheScreen();
  expect(screen.queryByTestId('mode-badge')).toBeNull(); // an Owner has no role chip
  const user = userEvent.setup();
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.replace).toHaveBeenCalledWith('/more');
});

test("an Admin's Workers is a bottom tab: no Back, and they can add workers", async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  await render(<WorkersScreen />);
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeOnTheScreen();
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Admin');
  expect(screen.getByTestId('new-worker')).toBeOnTheScreen();
});

test('while loading', async () => {
  Object.assign(mockData, { workers: null, joinCode: null });
  await render(<WorkersScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: /code/ })).not.toBeOnTheScreen();
});

test('no workers yet, no readable code yet: the admin can make one straight away', async () => {
  Object.assign(mockData, { workers: [], joinCode: { code: null, createdAt: null } });
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByText(/^No workers yet\. Tap “\+ Worker”/)).toBeOnTheScreen();
  expect(screen.getByText('No farm code to show yet.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Make farm code' }));
  expect(mockData.newJoinCode).toHaveBeenCalled();
});

test('replacing the code asks first, and can be cancelled', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Make a new code' }));
  expect(screen.getByText(/old code will stop working/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(mockData.newJoinCode).not.toHaveBeenCalled();

  await user.press(screen.getByRole('button', { name: 'Make a new code' }));
  await user.press(screen.getByRole('button', { name: 'Yes, make a new code' }));
  expect(mockData.newJoinCode).toHaveBeenCalled();
  expect(screen.queryByText(/old code will stop working/)).not.toBeOnTheScreen();
});

test('shows an error when a new code could not be made', async () => {
  mockData.newJoinCode.mockResolvedValue('No internet connection');
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Make a new code' }));
  await user.press(screen.getByRole('button', { name: 'Yes, make a new code' }));
  expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
});

test('Read on Team: sees the code and the list, but no buttons to change anything', async () => {
  ownerState.farm = { ...ownerFarm, role: 'supervisor', permissions: ['team:read'] };
  await render(<WorkersScreen />);
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager');
  expect(screen.getByTestId('farm-code')).toBeOnTheScreen();
  expect(screen.getByText('Ramesh')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Make a new code' })).not.toBeOnTheScreen();
  expect(screen.queryByTestId('new-worker')).not.toBeOnTheScreen();
  await open(userEvent.setup(), 'Ramesh');
  expect(screen.getByTestId('worker-detail-w1')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Reset PIN for Ramesh' })).not.toBeOnTheScreen();
});

test('a Viewer sees the list but never the farm code', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  await render(<WorkersScreen />);
  expect(screen.getByText('Ramesh')).toBeOnTheScreen();
  expect(screen.queryByTestId('farm-code')).not.toBeOnTheScreen();
});

test('adds a worker with a name and a 6-digit PIN', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await openAdd(user);
  expect(screen.getByTestId('edit-sheet')).toBeOnTheScreen();
  expect(screen.queryByTestId('new-worker')).not.toBeOnTheScreen();
  const add = screen.getByRole('button', { name: 'Add worker' });
  expect(add).toBeDisabled();
  await user.type(screen.getByLabelText('Worker name'), 'Geeta');
  await user.type(screen.getByLabelText('New worker PIN'), '12a345');
  expect(add).toBeDisabled(); // only digits kept: "12345", one short
  await user.type(screen.getByLabelText('New worker PIN'), '6');
  await user.press(add);
  expect(mockData.addWorker).toHaveBeenCalledWith('Geeta', '123456', undefined, '');
  expect(await screen.findByText('Geeta added. Tell them their PIN.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Worker name')).toHaveDisplayValue('');
});

test('shows why a worker could not be added', async () => {
  mockData.addWorker.mockResolvedValue('A worker with this name already exists on this farm');
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await openAdd(user);
  await user.type(screen.getByLabelText('Worker name'), 'Ramesh');
  await user.type(screen.getByLabelText('New worker PIN'), '123456');
  await user.press(screen.getByRole('button', { name: 'Add worker' }));
  expect(await screen.findByText('A worker with this name already exists on this farm')).toBeOnTheScreen();
  expect(screen.getByLabelText('Worker name')).toHaveDisplayValue('Ramesh');
});

test('resets a PIN', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Ramesh');
  await user.press(screen.getByRole('button', { name: 'Reset PIN for Ramesh' }));
  const save = screen.getByRole('button', { name: 'Save PIN' });
  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText('New PIN for Ramesh'), '98x76');
  expect(save).toBeDisabled(); // "9876": old length, not allowed for new PINs
  await user.type(screen.getByLabelText('New PIN for Ramesh'), '54');
  await user.press(save);
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { pin: '987654' });
  expect(screen.queryByLabelText('New PIN for Ramesh')).not.toBeOnTheScreen();
});

test('adds a worker with a Gmail for Google sign-in', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await openAdd(user);
  await user.type(screen.getByLabelText('Worker name'), 'Geeta');
  await user.type(screen.getByLabelText('New worker PIN'), '123456');
  await user.type(screen.getByLabelText('New worker Gmail'), 'geeta@gmail.com');
  await user.press(screen.getByRole('button', { name: 'Add worker' }));
  expect(mockData.addWorker).toHaveBeenCalledWith('Geeta', '123456', undefined, 'geeta@gmail.com');
  expect(screen.getByLabelText('New worker Gmail')).toHaveDisplayValue('');
  await close(user);
  expect(screen.getByTestId('new-worker')).toBeOnTheScreen();
});

test('flags workers who still have an old short PIN', async () => {
  mockData.workers = [{ ...ramesh, shortPin: true }, sita];
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByTestId('worker-w1')).toHaveTextContent(/old PIN/);
  expect(screen.getByTestId('worker-w2')).not.toHaveTextContent(/old PIN/);
  await user.press(screen.getByTestId('worker-w1'));
  expect(screen.getByTestId('shortpin-w1')).toHaveTextContent('Old short PIN: tap Reset PIN and give them a new 6-digit one.');
  expect(screen.queryByTestId('shortpin-w2')).not.toBeOnTheScreen();
});

test('a worker added by Gmail on People has no PIN yet: Set PIN instead of Reset PIN', async () => {
  mockData.workers = [{ ...sita, locked: false, email: 's@gmail.com', hasPin: false }];
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByTestId('worker-w2')).toHaveTextContent(/Google · limited · no PIN/);
  await user.press(screen.getByTestId('worker-w2'));
  expect(screen.getByTestId('google-w2')).toHaveTextContent('Google sign-in: s@gmail.com (not used yet) · No PIN yet');
  await user.press(screen.getByRole('button', { name: 'Set PIN for Sita' }));
  expect(screen.getByLabelText('New PIN for Sita')).toBeOnTheScreen();
});

test('shows who can sign in with Google', async () => {
  mockData.workers = [
    { ...ramesh, email: 'r@gmail.com', googleLinked: true },
    { ...sita, email: 's@gmail.com' },
    { ...mohan, googleLinked: true },
    babu,
  ];
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByText(/^Last login .* · Google · limited$/)).toBeOnTheScreen();
  const cases: [string, string, string][] = [
    ['Ramesh', 'w1', 'Google sign-in: r@gmail.com'],
    ['Sita', 'w2', 'Google sign-in: s@gmail.com (not used yet)'],
    ['Mohan', 'w3', 'Google sign-in linked'],
    ['Babu', 'w4', 'PIN only'],
  ];
  for (const [name, id, text] of cases) {
    await open(user, name);
    expect(screen.getByTestId(`google-${id}`)).toHaveTextContent(text);
    await close(user);
  }
});

test('adds, changes and removes a worker\'s Gmail', async () => {
  mockData.workers = [{ ...ramesh, email: 'r@gmail.com' }, babu];
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Babu');
  await user.press(screen.getByRole('button', { name: 'Add Gmail for Babu' }));
  await user.type(screen.getByLabelText('Gmail for Babu'), ' babu@gmail.com ');
  await user.press(screen.getByRole('button', { name: 'Save Gmail' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w4', { email: 'babu@gmail.com' });
  expect(screen.queryByLabelText('Gmail for Babu')).not.toBeOnTheScreen();
  await close(user);

  await open(user, 'Ramesh');
  await user.press(screen.getByRole('button', { name: 'Change Gmail for Ramesh' }));
  expect(screen.getByLabelText('Gmail for Ramesh')).toHaveDisplayValue('r@gmail.com');
  await user.clear(screen.getByLabelText('Gmail for Ramesh'));
  await user.press(screen.getByRole('button', { name: 'Remove Gmail' }));
  expect(mockData.updateWorker).toHaveBeenLastCalledWith('w1', { email: '' });

  await user.press(screen.getByRole('button', { name: 'Change Gmail for Ramesh' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('Gmail for Ramesh')).not.toBeOnTheScreen();
});

test("adds, changes and removes a worker's mobile number for codes by SMS", async () => {
  mockData.workers = [{ ...ramesh, phone: '+919876543210' }, babu];
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Babu');
  expect(screen.queryByTestId('phone-w4')).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Add mobile number for Babu' }));
  await user.type(screen.getByLabelText('Mobile number for Babu'), ' 98765 43210 ');
  await user.press(screen.getByRole('button', { name: 'Save number' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w4', { phone: '98765 43210' });
  expect(screen.queryByLabelText('Mobile number for Babu')).not.toBeOnTheScreen();
  await close(user);

  await open(user, 'Ramesh');
  expect(screen.getByTestId('phone-w1')).toHaveTextContent('Code by SMS: +919876543210');
  await user.press(screen.getByRole('button', { name: 'Change mobile number for Ramesh' }));
  expect(screen.getByLabelText('Mobile number for Ramesh')).toHaveDisplayValue('+919876543210');
  await user.clear(screen.getByLabelText('Mobile number for Ramesh'));
  await user.press(screen.getByRole('button', { name: 'Remove number' }));
  expect(mockData.updateWorker).toHaveBeenLastCalledWith('w1', { phone: '' });

  await user.press(screen.getByRole('button', { name: 'Change mobile number for Ramesh' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('Mobile number for Ramesh')).not.toBeOnTheScreen();
});

test('renames a worker (shown as their Gmail until now)', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Ramesh');
  await user.press(screen.getByRole('button', { name: 'Rename Ramesh' }));
  expect(screen.getByLabelText('New name for Ramesh')).toHaveDisplayValue('Ramesh');
  await user.clear(screen.getByLabelText('New name for Ramesh'));
  await user.type(screen.getByLabelText('New name for Ramesh'), ' Ramesh Kumar ');
  await user.press(screen.getByRole('button', { name: 'Save name' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { name: 'Ramesh Kumar' });
  await user.press(screen.getByRole('button', { name: 'Rename Ramesh' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('New name for Ramesh')).not.toBeOnTheScreen();
});

test('a failed PIN reset keeps the form open with the error; cancel closes it', async () => {
  mockData.updateWorker.mockResolvedValue('Worker not found');
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Ramesh');
  await user.press(screen.getByRole('button', { name: 'Reset PIN for Ramesh' }));
  await user.type(screen.getByLabelText('New PIN for Ramesh'), '987654');
  await user.press(screen.getByRole('button', { name: 'Save PIN' }));
  expect(await screen.findByText('Worker not found')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('New PIN for Ramesh')).not.toBeOnTheScreen();
});

test('turns workers off and on', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Ramesh');
  await user.press(screen.getByRole('button', { name: 'Turn off Ramesh' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { active: false });
  await close(user);
  await open(user, 'Mohan');
  await user.press(screen.getByRole('button', { name: 'Turn on Mohan' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w3', { active: true });
});

test('a load error offers to try again', async () => {
  mockData.error = 'No internet connection';
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByText('No internet connection')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Try again/ }));
  expect(mockData.refresh).toHaveBeenCalled();
});

test('every worker adds field entries; one limited by an older version can be put back', async () => {
  mockData.updateWorker.mockResolvedValueOnce('No internet connection').mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await open(user, 'Sita');
  expect(within(screen.getByTestId('worker-detail-w2')).getByText('Can’t use the farm phone')).toBeOnTheScreen();
  await close(user);
  // Usual access: no note and no button.
  await open(user, 'Babu');
  expect(within(screen.getByTestId('worker-detail-w4')).queryByText(/Can/)).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Let Babu add entries' })).not.toBeOnTheScreen();
  await close(user);
  await open(user, 'Ramesh');
  const r = within(screen.getByTestId('worker-detail-w1'));
  expect(r.getByText('Can only look at their entries')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Let Ramesh add entries' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { permissions: ['field:write'] });
  expect(await r.findByText('No internet connection')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Let Ramesh add entries' }));
  expect(mockData.updateWorker).toHaveBeenCalledTimes(2);
});

test('offline: the saved list with a grey line; no spinner, and the code shows when there is signal', async () => {
  Object.assign(mockData, { offline: true, joinCode: null });
  const r = await render(<WorkersScreen />);
  expect(screen.getByText('Offline, will update')).toBeOnTheScreen();
  expect(screen.getByText('Shows when there is signal.')).toBeOnTheScreen();
  expect(screen.getByText('Ramesh')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
  Object.assign(mockData, { workers: null });
  await r.rerender(<WorkersScreen />);
  expect(screen.getByText('Offline · will load when there is signal')).toBeOnTheScreen();
  expect(screen.queryByText(/^Workers \(/)).not.toBeOnTheScreen();
});

test('list first, then the farm code with Copy and Share on WhatsApp', async () => {
  const share = jest.requireMock('../../src/lib/share') as { copyText: jest.Mock; shareOnWhatsApp: jest.Mock };
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  const tree = JSON.stringify(screen.toJSON());
  expect(tree.indexOf('"worker-w1"')).toBeGreaterThan(0);
  expect(tree.indexOf('"worker-w1"')).toBeLessThan(tree.indexOf('"farm-code"'));
  await user.press(screen.getByRole('button', { name: 'Copy' }));
  expect(share.copyText).toHaveBeenCalledWith('QWVW-P8YN');
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Share on WhatsApp' }));
  expect(share.shareOnWhatsApp).toHaveBeenCalledWith(expect.stringContaining('tap "Sign in with PIN", then pick your name'));
});
