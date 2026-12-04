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
  api: { workers: jest.fn() },
}));
const workers = api.workers as jest.Mock;
const ramesh = { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false };
const old = { ...ramesh, id: 'w2', name: 'Old', active: false };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(ownerState, { farm: ownerFarm, viewAs: null, realRole: 'owner', canViewAs: true });
  workers.mockResolvedValue([ramesh, old]);
});
afterAll(() => Object.assign(ownerState, { viewAs: null, realRole: null, canViewAs: false }));

test('labels', () => {
  expect(viewAsLabel({ role: 'office' })).toBe('Admin');
  expect(viewAsLabel({ role: 'worker', session })).toBe('Ramesh (Worker)');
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
