import { render, screen, userEvent } from '@testing-library/react-native';
import WorkersScreen from '../../src/app/workers';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { JoinCode, ManagedWorker } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: {
  workers: ManagedWorker[] | null;
  joinCode: JoinCode | null;
  error: string | null;
  refresh: jest.Mock;
  addWorker: jest.Mock;
  updateWorker: jest.Mock;
  newJoinCode: jest.Mock;
} = {
  workers: null,
  joinCode: null,
  error: null,
  refresh: jest.fn(),
  addWorker: jest.fn(),
  updateWorker: jest.fn(),
  newJoinCode: jest.fn(),
};
jest.mock('../../src/lib/useWorkers', () => ({
  ...jest.requireActual('../../src/lib/useWorkers'),
  useWorkers: () => mockData,
}));

const ramesh: ManagedWorker = { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: '2026-11-30T10:00:00Z', locked: false };
const sita: ManagedWorker = { id: 'w2', name: 'Sita', active: true, lastLoginAt: null, locked: true };
const mohan: ManagedWorker = { id: 'w3', name: 'Mohan', active: false, lastLoginAt: null, locked: false };
const babu: ManagedWorker = { id: 'w4', name: 'Babu', active: true, lastLoginAt: null, locked: false };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.name = 'Gagan Mani';
  Object.assign(mockData, {
    workers: [ramesh, sita, mohan, babu],
    joinCode: { code: 'QWVW-P8YN', createdAt: '2026-12-01T00:00:00Z' },
    error: null,
  });
  mockData.addWorker.mockResolvedValue(null);
  mockData.updateWorker.mockResolvedValue(null);
  mockData.newJoinCode.mockResolvedValue(null);
});

test('signed out: back to the start screen', async () => {
  ownerState.farm = null;
  await render(<WorkersScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('shows the farm name, the farm code and each worker with their status', async () => {
  await render(<WorkersScreen />);
  expect(screen.getByText('Kovana Natural Farm')).toBeOnTheScreen();
  expect(screen.getByTestId('farm-code')).toHaveTextContent('QWVW-P8YN');
  expect(screen.getByText(/^Workers \(4\)/)).toBeOnTheScreen();
  expect(screen.getByText(/^Last login /)).toBeOnTheScreen();
  expect(screen.getByText('Locked for a while (wrong PINs)')).toBeOnTheScreen();
  expect(screen.getByText('Turned off')).toBeOnTheScreen();
  expect(screen.getByText('Never logged in')).toBeOnTheScreen();
});

test('greets the owner by first name in owner mode', async () => {
  await render(<WorkersScreen />);
  expect(screen.getByText('Welcome, Gagan')).toBeOnTheScreen();
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Owner mode · मालिक');
});

test('without a Google profile name it still says welcome', async () => {
  ownerState.name = null;
  await render(<WorkersScreen />);
  expect(screen.getByText('Welcome')).toBeOnTheScreen();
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
  expect(screen.getByText('No workers yet.')).toBeOnTheScreen();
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

test('Managers see the code but cannot replace it', async () => {
  ownerState.farm = { ...ownerFarm, role: 'supervisor' };
  await render(<WorkersScreen />);
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager mode · मैनेजर');
  expect(screen.getByTestId('farm-code')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Make a new code' })).not.toBeOnTheScreen();
});

test('adds a worker with a name and a 4–6 digit PIN', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  const add = screen.getByRole('button', { name: 'Add worker' });
  expect(add).toBeDisabled();
  await user.type(screen.getByLabelText('Worker name'), 'Geeta');
  await user.type(screen.getByLabelText('New worker PIN'), '12a3');
  expect(add).toBeDisabled(); // only digits kept: "123"
  await user.type(screen.getByLabelText('New worker PIN'), '4');
  await user.press(add);
  expect(mockData.addWorker).toHaveBeenCalledWith('Geeta', '1234');
  expect(await screen.findByText('Geeta added. Tell them their PIN.')).toBeOnTheScreen();
  expect(screen.getByLabelText('Worker name')).toHaveDisplayValue('');
});

test('shows why a worker could not be added', async () => {
  mockData.addWorker.mockResolvedValue('A worker with this name already exists on this farm');
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.type(screen.getByLabelText('Worker name'), 'Ramesh');
  await user.type(screen.getByLabelText('New worker PIN'), '1234');
  await user.press(screen.getByRole('button', { name: 'Add worker' }));
  expect(await screen.findByText('A worker with this name already exists on this farm')).toBeOnTheScreen();
  expect(screen.getByLabelText('Worker name')).toHaveDisplayValue('Ramesh');
});

test('resets a PIN', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Reset PIN for Ramesh' }));
  const save = screen.getByRole('button', { name: 'Save PIN' });
  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText('New PIN for Ramesh'), '98x76');
  await user.press(save);
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { pin: '9876' });
  expect(screen.queryByLabelText('New PIN for Ramesh')).not.toBeOnTheScreen();
});

test('a failed PIN reset keeps the form open with the error; cancel closes it', async () => {
  mockData.updateWorker.mockResolvedValue('Worker not found');
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Reset PIN for Ramesh' }));
  await user.type(screen.getByLabelText('New PIN for Ramesh'), '9876');
  await user.press(screen.getByRole('button', { name: 'Save PIN' }));
  expect(await screen.findByText('Worker not found')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('New PIN for Ramesh')).not.toBeOnTheScreen();
});

test('turns workers off and on', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Turn off Ramesh' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w1', { active: false });
  await user.press(screen.getByRole('button', { name: 'Turn on Mohan' }));
  expect(mockData.updateWorker).toHaveBeenCalledWith('w3', { active: true });
});

test('a load error offers to try again', async () => {
  mockData.error = 'No internet connection';
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  expect(screen.getByText('No internet connection')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(mockData.refresh).toHaveBeenCalled();
});

test('signs out and goes back to the start screen', async () => {
  const user = userEvent.setup();
  await render(<WorkersScreen />);
  await user.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(ownerState.signOut).toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith('/');
});

test('opens the Harvests screen', async () => {
  await render(<WorkersScreen />);
  await userEvent.setup().press(screen.getByTestId('open-harvests'));
  expect(router.push).toHaveBeenCalledWith('/harvests');
});
