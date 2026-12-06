import { render, screen, userEvent } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ApiError, api } from '../../src/lib/api';
import { ViewAsCard, ViewAsFrame, viewAsLabel } from '../../src/components/ViewAs';
import MoreScreen from '../../src/app/more';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import { session } from '../mocks/session';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { workers: jest.fn(), people: jest.fn() },
}));
const workers = api.workers as jest.Mock;
const people = api.people as jest.Mock;
const person = (id: string, name: string | null, role: string, isYou = false, email: string | null = null) =>
  ({ id, name, email, role, isYou, lastLoginAt: null, permissions: [] });
const ramesh = { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false };
const old = { ...ramesh, id: 'w2', name: 'Old', active: false };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(ownerState, { farm: ownerFarm, viewAs: null, realRole: 'owner', canViewAs: true });
  workers.mockResolvedValue([ramesh, old]);
  people.mockResolvedValue({
    members: [person('1', 'Gagan', 'owner', true), person('7', 'Sita', 'manager'), person('8', null, 'manager', false, 'm@x.y'), person('9', 'Vee', 'viewer')],
    invites: [],
  });
});
afterAll(() => Object.assign(ownerState, { viewAs: null, realRole: null, canViewAs: false }));

test('labels', () => {
  expect(viewAsLabel({ role: 'office' })).toBe('Admin');
  expect(viewAsLabel({ role: 'worker', session })).toBe('Ramesh (Worker)');
  const sita = { id: '7', name: 'Sita', token: 't', expiresAt: '2999-01-01' };
  expect(viewAsLabel({ role: 'manager', person: sita })).toBe('Sita (Manager)');
  // A role the app doesn't know still reads sensibly.
  expect(viewAsLabel({ role: 'boss' as never, person: sita })).toBe('Sita (boss)');
});

describe('the frame around every screen', () => {
  test('nothing extra when not previewing', async () => {
    await render(<ViewAsFrame><Text>screen</Text></ViewAsFrame>);
    expect(screen.getByText('screen')).toBeOnTheScreen();
    expect(screen.queryByTestId('view-as-banner')).not.toBeOnTheScreen();
  });

  test('a strip says who you are viewing as; Exit goes back to the Owner', async () => {
    ownerState.viewAs = { role: 'manager' };
    await render(<ViewAsFrame><Text>screen</Text></ViewAsFrame>);
    expect(screen.getByText('Viewing as Manager · nothing is saved')).toBeOnTheScreen();
    expect(screen.getByText('screen')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByLabelText('Exit preview'));
    expect(ownerState.stopViewAs).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/more');
  });
});

describe('More → View as', () => {
  test('only Owners see it', async () => {
    ownerState.canViewAs = false;
    await render(<ViewAsCard />);
    expect(screen.queryByTestId('view-as')).not.toBeOnTheScreen();
    ownerState.canViewAs = true;
    ownerState.farm = null;
    await render(<ViewAsCard />);
    expect(screen.queryByTestId('view-as')).not.toBeOnTheScreen();
  });

  test('Manager, Admin and Viewer open the owner screens as that role', async () => {
    await render(<ViewAsCard />);
    const user = userEvent.setup();
    expect(screen.queryByText('Back to Owner')).not.toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as Admin'));
    expect(ownerState.viewAsRole).toHaveBeenCalledWith('office');
    expect(router.replace).toHaveBeenCalledWith('/owner');
  });

  test('Worker lists the active workers; picking one opens their screens', async () => {
    await render(<ViewAsCard />);
    const user = userEvent.setup();
    await user.press(screen.getByLabelText('View as Worker'));
    expect(workers).toHaveBeenCalledWith('gtok', 'f1');
    expect(await screen.findByLabelText('View as Ramesh')).toBeOnTheScreen();
    expect(screen.queryByLabelText('View as Old')).not.toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as Ramesh'));
    expect(ownerState.viewAsWorker).toHaveBeenCalledWith('w1');
    expect(router.replace).toHaveBeenCalledWith('/home');
  });

  test('Manager stays the generic view; one manager is optional and opens their own view', async () => {
    await render(<ViewAsCard />);
    const user = userEvent.setup();
    await user.press(screen.getByLabelText('View as one manager'));
    // The Owner's own login lists the people, even while viewing as someone.
    expect(ownerState.ownToken).toHaveBeenCalled();
    expect(people).toHaveBeenCalledWith('gtok', 'f1');
    expect(await screen.findByLabelText('View as Sita')).toBeOnTheScreen();
    expect(screen.getByLabelText('View as m@x.y')).toBeOnTheScreen();
    expect(screen.queryByLabelText('View as Vee')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('View as Gagan')).not.toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as Sita'));
    expect(ownerState.viewAsPerson).toHaveBeenCalledWith('7');
    expect(router.replace).toHaveBeenCalledWith('/owner');
    expect(ownerState.viewAsRole).not.toHaveBeenCalled();
  });

  test('says it is loading the managers', async () => {
    people.mockReturnValueOnce(new Promise(() => undefined));
    await render(<ViewAsCard />);
    await userEvent.setup().press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByText('Loading managers…')).toBeOnTheScreen();
  });

  test('one manager: none yet, and errors', async () => {
    people
      .mockResolvedValueOnce({ members: [person('1', 'Gagan', 'owner', true)], invites: [] })
      .mockRejectedValueOnce(new ApiError('No internet connection', 0))
      .mockResolvedValueOnce({ members: [person('7', 'Sita', 'manager')], invites: [] });
    await render(<ViewAsCard />);
    const user = userEvent.setup();
    await user.press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByText('No managers yet. Invite one on People & roles first.')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
    ownerState.viewAsPerson.mockRejectedValueOnce(new ApiError('Person not found', 404));
    await user.press(screen.getByLabelText('View as one manager'));
    await user.press(await screen.findByLabelText('View as Sita'));
    expect(await screen.findByText('Person not found')).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('a manager with no name or email is listed as Manager', async () => {
    people.mockResolvedValueOnce({ members: [person('7', null, 'manager')], invites: [] });
    await render(<ViewAsCard />);
    await userEvent.setup().press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByTestId('view-as-managers')).toBeOnTheScreen();
    expect(screen.getAllByText('Manager')).toHaveLength(2); // the chip, and the unnamed manager
  });

  test('viewing as one manager: the strip names them, the Manager chip is not marked, Worker hides the managers', async () => {
    ownerState.viewAs = { role: 'manager', person: { id: '7', name: 'Sita', token: 't', expiresAt: '2999-01-01' } };
    await render(<ViewAsFrame><Text>screen</Text></ViewAsFrame>);
    expect(screen.getByText('Viewing as Sita (Manager) · nothing is saved')).toBeOnTheScreen();
    await render(<ViewAsCard />);
    expect(screen.getByLabelText('View as Manager')).not.toBeSelected();
    const user = userEvent.setup();
    await user.press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByTestId('view-as-managers')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as Worker'));
    expect(await screen.findByTestId('view-as-workers')).toBeOnTheScreen();
    expect(screen.queryByTestId('view-as-managers')).not.toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as one manager'));
    expect(await screen.findByTestId('view-as-managers')).toBeOnTheScreen();
    expect(screen.queryByTestId('view-as-workers')).not.toBeOnTheScreen();
    await user.press(screen.getByText('Back to Owner'));
    expect(ownerState.stopViewAs).toHaveBeenCalled();
    expect(screen.queryByTestId('view-as-managers')).not.toBeOnTheScreen();
  });

  test('says it is loading the workers', async () => {
    workers.mockReturnValueOnce(new Promise(() => undefined));
    await render(<ViewAsCard />);
    await userEvent.setup().press(screen.getByLabelText('View as Worker'));
    expect(await screen.findByText('Loading workers…')).toBeOnTheScreen();
  });

  test('no workers yet, and errors', async () => {
    workers.mockResolvedValueOnce([old]).mockRejectedValueOnce(new ApiError('No internet connection', 0));
    await render(<ViewAsCard />);
    const user = userEvent.setup();
    await user.press(screen.getByLabelText('View as Worker'));
    expect(await screen.findByText('No workers yet. Add one on Workers first.')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('View as Worker'));
    expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
    workers.mockResolvedValueOnce([ramesh]);
    ownerState.viewAsWorker.mockRejectedValueOnce(new ApiError('Worker not found', 404));
    await user.press(screen.getByLabelText('View as Worker'));
    await user.press(await screen.findByLabelText('View as Ramesh'));
    expect(await screen.findByText('Worker not found')).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
  });

  test('while previewing: the current one is marked and Back to Owner ends it', async () => {
    ownerState.viewAs = { role: 'viewer' };
    await render(<ViewAsCard />);
    expect(screen.getByLabelText('View as Viewer')).toBeSelected();
    await userEvent.setup().press(screen.getByText('Back to Owner'));
    expect(ownerState.stopViewAs).toHaveBeenCalled();
  });

  test("More keeps saying who you really are while the screens show another role", async () => {
    Object.assign(ownerState, { farm: managerFarm, viewAs: { role: 'manager' } });
    await render(<MoreScreen />);
    expect(screen.getByText('Owner · Kovana Natural Farm')).toBeOnTheScreen();
    expect(screen.getByTestId('view-as')).toBeOnTheScreen();
  });
});
