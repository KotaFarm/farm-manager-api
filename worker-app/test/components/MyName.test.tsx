import { render, screen, userEvent } from '@testing-library/react-native';
import { MyName } from '../../src/components/MyName';
import { api } from '../../src/lib/api';
import { session, state } from '../mocks/session';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { renameMe: jest.fn() } }));
const mockRename = (api as unknown as { renameMe: jest.Mock }).renameMe;

beforeEach(() => {
  jest.clearAllMocks();
  state.session = session;
});

test('signed out: nothing', async () => {
  state.session = null;
  await render(<MyName />);
  expect(screen.queryByText(/Change my name/)).not.toBeOnTheScreen();
});

test('a worker changes their own name; it is kept in the saved login', async () => {
  mockRename.mockResolvedValue({ id: 'w1', name: 'Ramesh Kumar' });
  const user = userEvent.setup();
  await render(<MyName />);
  await user.press(screen.getByText(/Change my name/));
  expect(screen.getByLabelText('Your name')).toHaveDisplayValue('Ramesh');
  await user.type(screen.getByLabelText('Your name'), ' Kumar ');
  await user.press(screen.getByText(/Save name/));
  expect(mockRename).toHaveBeenCalledWith('tok', 'Ramesh Kumar');
  expect(state.setSession).toHaveBeenCalledWith({ ...session, worker: { id: 'w1', name: 'Ramesh Kumar' } });
  expect(screen.queryByTestId('my-name')).not.toBeOnTheScreen();
});

test('a refusal stays on screen; Cancel closes', async () => {
  mockRename.mockRejectedValue(new Error('A worker with this name already exists on this farm'));
  const user = userEvent.setup();
  await render(<MyName />);
  await user.press(screen.getByText(/Change my name/));
  await user.clear(screen.getByLabelText('Your name'));
  await user.type(screen.getByLabelText('Your name'), 'Sita');
  await user.press(screen.getByText(/Save name/));
  expect(await screen.findByText(/already exists/)).toBeOnTheScreen();
  await user.press(screen.getByText(/Cancel/));
  expect(screen.queryByTestId('my-name')).not.toBeOnTheScreen();
});
