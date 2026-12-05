import { render, screen, userEvent, within } from '@testing-library/react-native';
import PeopleScreen from '../../src/app/people';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { FarmInvite, FarmPerson, ManagedWorker, PeopleList } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: {
  people: PeopleList | null;
  workers: ManagedWorker[] | null;
  inviteWorker: jest.Mock;
  setWorkerRole: jest.Mock;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  invite: jest.Mock;
  updateInvite: jest.Mock;
  removeInvite: jest.Mock;
  updatePerson: jest.Mock;
  removePerson: jest.Mock;
} = {
  people: null,
  workers: null,
  inviteWorker: jest.fn(),
  setWorkerRole: jest.fn(),
  error: null,
  offline: false,
  refresh: jest.fn(),
  invite: jest.fn(),
  updateInvite: jest.fn(),
  removeInvite: jest.fn(),
  updatePerson: jest.fn(),
  removePerson: jest.fn(),
};
const mockUsage: { summary: unknown; error: string | null } = {
  summary: { days: 30, since: '2026-11-04T00:00:00Z', people: [{ key: 'worker:w1', label: 'Sonu', kind: 'worker', lastAt: '2026-12-01T00:00:00Z', activeDays: 1, screens: 1, actions: 0, minutes: 1 }], events: [] },
  error: null,
};
jest.mock('../../src/lib/useUsage', () => ({ useUsage: () => mockUsage }));
jest.mock('../../src/lib/usePeople', () => ({
  ...jest.requireActual('../../src/lib/usePeople'),
  usePeople: () => mockData,
}));

const gagan: FarmPerson = {
  id: '1',
  email: 'g@x.co',
  name: 'Gagan',
  lastLoginAt: '2026-11-30T10:00:00Z',
  role: 'owner',
  permissions: ['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write'],
  isYou: true,
};
const ajay: FarmPerson = {
  id: '2',
  email: 'ajay@x.co',
  name: null,
  lastLoginAt: null,
  role: 'manager',
  permissions: ['field:write', 'sales:write', 'team:read', 'hours:read'],
  isYou: false,
};
const noName: FarmPerson = { ...ajay, id: '3', email: null };
const invite: FarmInvite = { id: '8', email: 'new@x.co', role: 'office', permissions: ['team:write', 'hours:read'] };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { people: { members: [gagan, ajay, noName], invites: [invite] }, workers: null, error: null, offline: false });
  for (const fn of ['setWorkerRole', 'inviteWorker', 'invite', 'updateInvite', 'removeInvite', 'updatePerson', 'removePerson'] as const) {
    mockData[fn].mockResolvedValue(null);
  }
});

test('signed out: back to the start screen; anyone but an Owner: back to owner home', async () => {
  ownerState.farm = null;
  await render(<PeopleScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  for (const role of ['manager', 'office', 'viewer']) {
    ownerState.farm = { ...managerFarm, role };
    await render(<PeopleScreen />);
    expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
  }
});

test('lists people and invites with their role', async () => {
  await render(<PeopleScreen />);
  expect(screen.getByText(/People \(3\)/)).toBeOnTheScreen();
  const me = within(screen.getByTestId('person-1'));
  expect(me.getByText('Gagan (you)')).toBeOnTheScreen();
  expect(me.getByText(/g@x.co · Last sign-in/)).toBeOnTheScreen();
  expect(me.getByText('Owner')).toBeOnTheScreen();
  expect(me.queryByRole('button', { name: /Remove access/ })).not.toBeOnTheScreen();
  const a = within(screen.getByTestId('person-2'));
  expect(a.getByText('ajay@x.co')).toBeOnTheScreen();
  expect(a.getByText('Never signed in')).toBeOnTheScreen();
  expect(a.getByText('Manager')).toBeOnTheScreen();
  expect(within(screen.getByTestId('person-3')).getByText('Someone')).toBeOnTheScreen();
  expect(within(screen.getByTestId('invite-8')).getByText('Invited, not signed in yet')).toBeOnTheScreen();
  expect(within(screen.getByTestId('invite-8')).getByText('Admin')).toBeOnTheScreen();
  // App use, below the people.
  expect(within(screen.getByTestId('app-use')).getByText(/Sonu/)).toBeOnTheScreen();
});

test('shows a spinner while loading, no invite section when none, and load errors with retry', async () => {
  mockData.people = null;
  mockData.error = 'No internet connection';
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  expect(screen.queryByText(/People \(/)).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Try again/ }));
  expect(mockData.refresh).toHaveBeenCalled();
  mockData.error = null;
  mockData.people = { members: [ajay], invites: [] };
  await render(<PeopleScreen />);
  expect(screen.queryByText(/Waiting to sign in/)).not.toBeOnTheScreen();
});

test('invites a Manager with the usual permissions', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  const send = screen.getByRole('button', { name: 'Send invite' });
  expect(send).toBeDisabled();
  await user.type(screen.getByLabelText('Google email'), 'ravi@gmail.com');
  await user.press(send);
  expect(mockData.invite).toHaveBeenCalledWith('ravi@gmail.com', { role: 'manager' });
  expect(await screen.findByText('ravi@gmail.com can now sign in.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Google email')).toHaveDisplayValue('');
});

test('invites a Viewer or an Admin, one line saying what each may do, and shows errors', async () => {
  mockData.invite.mockResolvedValueOnce('This email is already invited to another farm');
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'ravi@gmail.com');
  expect(screen.getByText(/Runs the field day to day/)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Role Custom' })).not.toBeOnTheScreen();
  await user.press(screen.getAllByRole('button', { name: 'Role Viewer' })[0]);
  expect(screen.getByText(/Changes nothing/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Send invite' }));
  expect(mockData.invite).toHaveBeenCalledWith('ravi@gmail.com', { role: 'viewer' });
  expect(await screen.findByText('This email is already invited to another farm')).toBeOnTheScreen();
  await user.press(screen.getAllByRole('button', { name: 'Role Admin' })[0]);
  expect(screen.getByText(/Office: workers, PINs/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Send invite' }));
  expect(mockData.invite).toHaveBeenLastCalledWith('ravi@gmail.com', { role: 'office' });
});

test("changes a person's role, with cancel and errors", async () => {
  mockData.updatePerson.mockResolvedValueOnce('Not allowed').mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Change ajay@x.co' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  await user.press(screen.getByRole('button', { name: 'Change ajay@x.co' }));
  const card = within(screen.getByTestId('person-2'));
  expect(card.getByRole('button', { name: 'Role Manager' })).toBeSelected();
  await user.press(card.getByRole('button', { name: 'Role Owner' }));
  await user.press(card.getByRole('button', { name: 'Save' }));
  expect(mockData.updatePerson).toHaveBeenCalledWith('2', { role: 'owner' });
  expect(await card.findByText('Not allowed')).toBeOnTheScreen();
  await user.press(card.getByRole('button', { name: 'Save' }));
  expect(screen.queryByText('Not allowed')).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeOnTheScreen();
});

test('removes a person after asking', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Remove access ajay@x.co' }));
  expect(screen.getByText('ajay@x.co will no longer be able to sign in to this farm.')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(mockData.removePerson).not.toHaveBeenCalled();
  await user.press(screen.getByRole('button', { name: 'Remove access ajay@x.co' }));
  await user.press(screen.getByRole('button', { name: 'Yes, remove access' }));
  expect(mockData.removePerson).toHaveBeenCalledWith('2');
});

test('changes and cancels an invite', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Change new@x.co' }));
  const card = within(screen.getByTestId('invite-8'));
  await user.press(card.getByRole('button', { name: 'Role Manager' }));
  await user.press(card.getByRole('button', { name: 'Save' }));
  expect(mockData.updateInvite).toHaveBeenCalledWith('8', { role: 'manager' });
  await user.press(screen.getByRole('button', { name: 'Cancel invite new@x.co' }));
  await user.press(screen.getByRole('button', { name: 'Yes, cancel invite' }));
  expect(mockData.removeInvite).toHaveBeenCalledWith('8');
});

test('back goes back, or to the owner home', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.replace).toHaveBeenCalledWith('/more');
});

test('offline: the saved list with a grey line, or just the line when nothing is saved', async () => {
  Object.assign(mockData, { offline: true });
  const r = await render(<PeopleScreen />);
  expect(screen.getByText('Offline, will update')).toBeOnTheScreen();
  expect(screen.getByText('People (3)')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
  Object.assign(mockData, { people: null });
  await r.rerender(<PeopleScreen />);
  expect(screen.getByText('Offline · will load when there is signal')).toBeOnTheScreen();
});

const worker = (over: Partial<ManagedWorker>): ManagedWorker => ({
  id: 'w1',
  name: 'Ramesh',
  active: true,
  lastLoginAt: null,
  locked: false,
  email: null,
  googleLinked: false,
  hasPin: true,
  ...over,
});

test('Worker role: a new worker gets the Gmail (no PIN needed)', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'sita@gmail.com');
  await user.press(screen.getByLabelText('Role Worker'));
  expect(screen.getByText(/straight to their worker account/)).toBeOnTheScreen();
  expect(screen.getByText('Add worker')).toBeDisabled();
  await user.type(screen.getByLabelText('New worker name'), ' Sita ');
  await user.press(screen.getByText('Add worker'));
  expect(mockData.inviteWorker).toHaveBeenCalledWith('sita@gmail.com', { name: 'Sita' });
  expect(screen.getByText('sita@gmail.com can now sign in.')).toBeOnTheScreen();
  expect(mockData.invite).not.toHaveBeenCalled();
});

test('Worker role: an existing worker without a Gmail can be picked, so no second worker is made', async () => {
  const user = userEvent.setup();
  mockData.workers = [worker({}), worker({ id: 'w2', name: 'Sita', email: 's@gmail.com' }), worker({ id: 'w3', name: 'Off', active: false })];
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'r@gmail.com');
  await user.press(screen.getByLabelText('Role Worker'));
  expect(screen.queryByLabelText('Worker Sita')).toBeNull(); // already has a Gmail
  expect(screen.queryByLabelText('Worker Off')).toBeNull(); // turned off
  await user.press(screen.getByLabelText('Worker Ramesh'));
  expect(screen.queryByLabelText('New worker name')).toBeNull();
  await user.press(screen.getByText('Give Ramesh this Gmail'));
  expect(mockData.inviteWorker).toHaveBeenCalledWith('r@gmail.com', { workerId: 'w1' });
});

test('Worker role: tapping the picked worker again goes back to a new name; errors show', async () => {
  const user = userEvent.setup();
  mockData.workers = [worker({})];
  mockData.inviteWorker.mockResolvedValueOnce('This Gmail already has a role on People & roles.');
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'r@gmail.com');
  await user.press(screen.getByLabelText('Role Worker'));
  await user.press(screen.getByLabelText('Worker Ramesh'));
  await user.press(screen.getByLabelText('Worker Ramesh'));
  expect(screen.getByLabelText('New worker name')).toBeOnTheScreen();
  expect(screen.getAllByText('Or a new worker: name').length).toBeGreaterThan(0);
  await user.type(screen.getByLabelText('New worker name'), 'Raju');
  await user.press(screen.getByText('Add worker'));
  expect(screen.getByText(/already has a role/)).toBeOnTheScreen();
});

test('Worker is a role like any other: a person or an invite can be changed to Worker, with a warning', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByLabelText('Change ajay@x.co'));
  expect(screen.getAllByLabelText('Role Worker')).toHaveLength(2); // invite form + this card
  await user.press(screen.getAllByLabelText('Role Worker')[1]);
  expect(screen.getByText(/They move to a worker account/)).toBeOnTheScreen();
  await user.press(screen.getByText('Save'));
  expect(mockData.updatePerson).toHaveBeenCalledWith('2', { role: 'worker' });

  await user.press(screen.getByLabelText('Change new@x.co'));
  await user.press(screen.getAllByLabelText('Role Worker')[1]);
  await user.press(screen.getByText('Save'));
  expect(mockData.updateInvite).toHaveBeenCalledWith('8', { role: 'worker' });
});

test('keeping the same role shows no warning', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByLabelText('Change ajay@x.co'));
  await user.press(screen.getAllByLabelText('Role Viewer')[1]);
  expect(screen.queryByText(/They move to a worker account/)).toBeNull();
  expect(screen.queryByText(/They stop being a worker/)).toBeNull();
});

test('lists active workers who sign in with Google; Change moves one to a member role', async () => {
  const user = userEvent.setup();
  mockData.workers = [
    worker({}),
    worker({ id: 'w2', name: 'Sita', email: 's@gmail.com', hasPin: false }),
    worker({ id: 'w3', name: 'Mohan', email: 'm@gmail.com', googleLinked: true }),
    worker({ id: 'w4', name: 'Off', email: 'off@gmail.com', active: false }),
  ];
  await render(<PeopleScreen />);
  expect(screen.getByText(/Workers with Google \(2\)/)).toBeOnTheScreen();
  const sita = within(screen.getByTestId('google-worker-w2'));
  expect(sita.getByText('s@gmail.com · Not signed in yet · No PIN')).toBeOnTheScreen();
  expect(sita.getByText('Worker')).toBeOnTheScreen();
  expect(within(screen.getByTestId('google-worker-w3')).getByText('m@gmail.com · Signed in')).toBeOnTheScreen();
  expect(screen.queryByTestId('google-worker-w4')).toBeNull();
  expect(sita.queryByText(/Remove/)).toBeNull();

  await user.press(screen.getByLabelText('Change Sita'));
  await user.press(screen.getAllByLabelText('Role Manager')[1]);
  expect(screen.getByText(/They stop being a worker/)).toBeOnTheScreen();
  await user.press(screen.getByText('Save'));
  expect(mockData.setWorkerRole).toHaveBeenCalledWith('w2', { role: 'manager' });

  await user.press(screen.getByText('Manage workers'));
  expect(router.push).toHaveBeenCalledWith('/workers');
});
