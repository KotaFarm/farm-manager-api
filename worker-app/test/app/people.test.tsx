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
  refresh: jest.Mock;
  invite: jest.Mock;
  updateInvite: jest.Mock;
  removeInvite: jest.Mock;
  updatePerson: jest.Mock;
  removePerson: jest.Mock;
} = {
  people: null,
  error: null,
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
  role: 'admin',
  permissions: ['people.manage'],
  usesPreset: false,
  isYou: true,
};
const ajay: FarmPerson = {
  id: '2',
  email: 'ajay@x.co',
  name: null,
  lastLoginAt: null,
  role: 'manager',
  permissions: ['work', 'harvests', 'plantings', 'sales', 'reports', 'entries.edit', 'staff.manage', 'setup.manage'],
  usesPreset: true,
  isYou: false,
};
const noName: FarmPerson = { ...ajay, id: '3', email: null };
const invite: FarmInvite = { id: '8', email: 'new@x.co', role: 'admin', permissions: ['reports'], usesPreset: false };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { people: { members: [gagan, ajay, noName], invites: [invite] }, error: null });
  for (const fn of ['invite', 'updateInvite', 'removeInvite', 'updatePerson', 'removePerson'] as const) {
    mockData[fn].mockResolvedValue(null);
  }
});

test('signed out: back to the start screen; without people.manage: back to owner home', async () => {
  ownerState.farm = null;
  await render(<PeopleScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = managerFarm;
  await render(<PeopleScreen />);
  expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
});

test('lists people and invites with a summary of their permissions', async () => {
  await render(<PeopleScreen />);
  expect(screen.getByText(/People \(3\)/)).toBeOnTheScreen();
  const me = within(screen.getByTestId('person-1'));
  expect(me.getByText('Gagan (you)')).toBeOnTheScreen();
  expect(me.getByText(/g@x.co · Last sign-in/)).toBeOnTheScreen();
  expect(me.getByText('Admin · 1 permissions chosen')).toBeOnTheScreen();
  expect(me.queryByRole('button', { name: /Remove access/ })).not.toBeOnTheScreen();
  const a = within(screen.getByTestId('person-2'));
  expect(a.getByText('ajay@x.co')).toBeOnTheScreen();
  expect(a.getByText('Never signed in')).toBeOnTheScreen();
  expect(a.getByText('Manager · usual permissions')).toBeOnTheScreen();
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

test('invites an Admin with extra ticks, and shows errors', async () => {
  mockData.invite.mockResolvedValueOnce('This email is already invited to another farm');
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.type(screen.getByLabelText('Google email'), 'ravi@gmail.com');
  await user.press(screen.getAllByRole('button', { name: 'Role Admin' })[0]);
  const box = screen.getAllByRole('checkbox', { name: 'Work log' })[0];
  expect(box).not.toBeChecked();
  await user.press(box);
  expect(box).toBeChecked();
  await user.press(screen.getAllByRole('checkbox', { name: 'Make a new farm code' })[0]); // untick
  await user.press(screen.getByRole('button', { name: 'Send invite' }));
  expect(mockData.invite).toHaveBeenCalledWith('ravi@gmail.com', {
    role: 'admin',
    permissions: ['work', 'reports', 'staff.manage', 'people.manage', 'setup.manage'],
  });
  expect(await screen.findByText('This email is already invited to another farm')).toBeOnTheScreen();
});

test("changes a person's ticks, with cancel and errors", async () => {
  mockData.updatePerson.mockResolvedValueOnce('Not allowed').mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<PeopleScreen />);
  await user.press(screen.getByRole('button', { name: 'Change ajay@x.co' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  await user.press(screen.getByRole('button', { name: 'Change ajay@x.co' }));
  const card = within(screen.getByTestId('person-2'));
  await user.press(card.getByRole('checkbox', { name: 'Sales and customers' }));
  await user.press(card.getByRole('button', { name: 'Save' }));
  const expected = {
    role: 'manager',
    permissions: ['work', 'harvests', 'plantings', 'reports', 'entries.edit', 'staff.manage', 'setup.manage'],
  };
  expect(mockData.updatePerson).toHaveBeenCalledWith('2', expected);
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
  expect(router.replace).toHaveBeenCalledWith('/owner');
});
