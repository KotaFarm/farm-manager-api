import { render, screen, userEvent, within } from '@testing-library/react-native';
import PeopleScreen from '../../src/app/people';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { FarmInvite, FarmPerson, PeopleList } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: {
  people: PeopleList | null;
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
  error: null,
  offline: false,
  refresh: jest.fn(),
  invite: jest.fn(),
  updateInvite: jest.fn(),
  removeInvite: jest.fn(),
  updatePerson: jest.fn(),
  removePerson: jest.fn(),
};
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
  permissions: ['field:read', 'team:write'],
  usesPreset: false,
  isYou: true,
};
const ajay: FarmPerson = {
  id: '2',
  email: 'ajay@x.co',
  name: null,
  lastLoginAt: null,
  role: 'manager',
  permissions: ['field:write', 'sales:write', 'team:read'],
  usesPreset: true,
  isYou: false,
};
const noName: FarmPerson = { ...ajay, id: '3', email: null };
const invite: FarmInvite = { id: '8', email: 'new@x.co', role: 'owner', permissions: ['sales:read'], usesPreset: false };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { people: { members: [gagan, ajay, noName], invites: [invite] }, error: null, offline: false });
  for (const fn of ['invite', 'updateInvite', 'removeInvite', 'updatePerson', 'removePerson'] as const) {
    mockData[fn].mockResolvedValue(null);
  }
});

test('signed out: back to the start screen; without Team access: back to owner home', async () => {
  ownerState.farm = null;
  await render(<PeopleScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = { ...managerFarm, permissions: [] };
  await render(<PeopleScreen />);
  expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
});

test('lists people and invites with a summary of their permissions', async () => {
  await render(<PeopleScreen />);
  expect(screen.getByText(/People \(3\)/)).toBeOnTheScreen();
  const me = within(screen.getByTestId('person-1'));
  expect(me.getByText('Gagan (you)')).toBeOnTheScreen();
  expect(me.getByText(/g@x.co · Last sign-in/)).toBeOnTheScreen();
  expect(me.getByText('Custom: Field (read), Team (write)')).toBeOnTheScreen();
  expect(me.queryByRole('button', { name: /Remove access/ })).not.toBeOnTheScreen();
  const a = within(screen.getByTestId('person-2'));
  expect(a.getByText('ajay@x.co')).toBeOnTheScreen();
  expect(a.getByText('Never signed in')).toBeOnTheScreen();
  expect(a.getByText('Manager')).toBeOnTheScreen();
  expect(within(screen.getByTestId('person-3')).getByText('Someone')).toBeOnTheScreen();
  expect(within(screen.getByTestId('invite-8')).getByText('Invited, not signed in yet')).toBeOnTheScreen();
});

test('shows a spinner while loading, no invite section when none, and load errors with retry', async () => {
  mockData.people = null;
  mockData.error = 'No internet connection';
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  expect(screen.queryByText(/People \(/)).not.toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Try again' }));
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

test('invites a Viewer, or a Custom mix of Read and Write, and shows errors', async () => {
  mockData.invite.mockResolvedValueOnce('This email is already invited to another farm');
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'ravi@gmail.com');
  // The usual roles: no per-area choices on show.
  expect(screen.getByText('Changes Field and Sales, views Team')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Field: Write' })).not.toBeOnTheScreen();
  await user.press(screen.getAllByRole('button', { name: 'Role Viewer' })[0]);
  expect(screen.getByText('Views everything, changes nothing')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Send invite' }));
  expect(mockData.invite).toHaveBeenCalledWith('ravi@gmail.com', { role: 'viewer' });
  expect(await screen.findByText('This email is already invited to another farm')).toBeOnTheScreen();

  // Custom starts from the role picked last, then each area is set by hand.
  await user.press(screen.getAllByRole('button', { name: 'Role Custom' })[0]);
  expect(screen.getAllByRole('button', { name: 'Field: Read' })[0]).toBeSelected();
  const write = screen.getAllByRole('button', { name: 'Field: Write' })[0];
  await user.press(write);
  expect(write).toBeSelected();
  await user.press(screen.getAllByRole('button', { name: 'Team: None' })[0]);
  await user.press(screen.getByRole('button', { name: 'Send invite' }));
  expect(mockData.invite).toHaveBeenLastCalledWith('ravi@gmail.com', {
    role: 'manager',
    permissions: ['field:write', 'sales:read'],
  });
});

test("changes a person's role or Custom access, with cancel and errors", async () => {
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

test('a Custom person opens on Custom; matching a role again saves just the role', async () => {
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Change Gagan (you)' }));
  const card = within(screen.getByTestId('person-1'));
  expect(card.getByRole('button', { name: 'Role Custom' })).toBeSelected();
  expect(card.getByRole('button', { name: 'Team: Write' })).toBeSelected();
  await user.press(card.getByRole('button', { name: 'Field: Write' }));
  await user.press(card.getByRole('button', { name: 'Sales: Write' }));
  await user.press(card.getByRole('button', { name: 'Save' }));
  expect(mockData.updatePerson).toHaveBeenCalledWith('1', { role: 'owner' });
});

test('Read on Team: sees everyone, but cannot invite or change anyone', async () => {
  ownerState.farm = managerFarm; // Manager preset: Team (read)
  await render(<PeopleScreen />);
  expect(screen.getByText('Gagan (you)')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Google email')).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Change ajay@x.co' })).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Cancel invite new@x.co' })).not.toBeOnTheScreen();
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
