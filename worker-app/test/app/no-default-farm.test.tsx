import { render, screen, userEvent } from '@testing-library/react-native';
import { router } from '../mocks/expo-router';
import { state } from '../mocks/session';
import { ownerState } from '../mocks/owner';
import LoginScreen from '../../src/app/login';
import StartScreen from '../../src/app/start';

// A build with no default farm (EXPO_PUBLIC_DEFAULT_FARM=-): every worker phone types a farm code once.
jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/config', () => ({ ...jest.requireActual('../../src/lib/config'), DEFAULT_FARM: '' }));

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, { ready: true, device: null, session: null });
  Object.assign(ownerState, { enabled: true, ready: true, farm: null });
});

test('the sign-in screen offers farm code and PIN', async () => {
  await render(<StartScreen />);
  expect(screen.getByText(/फ़ार्म कोड और पिन से/)).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Use farm code and PIN' }));
  expect(router.push).toHaveBeenCalledWith('/setup');
});

test('without Google sign-in, and on the names screen with no setup, goes to the farm code', async () => {
  ownerState.enabled = false;
  await render(<StartScreen />);
  expect(screen.getByText('redirect:/setup')).toBeOnTheScreen();
  await render(<LoginScreen />);
  expect(screen.getAllByText('redirect:/setup').length).toBeGreaterThan(0);
});
