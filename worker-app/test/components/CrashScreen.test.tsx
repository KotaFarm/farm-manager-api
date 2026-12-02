import { render, screen, userEvent } from '@testing-library/react-native';
import { ErrorBoundary } from '../../src/app/_layout';
import { reportError } from '../../src/lib/errors';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/errors', () => ({ reportError: jest.fn(async () => undefined), startErrorReporting: jest.fn() }));

test('a crashed screen shows a friendly page, reports the error, and can try again', async () => {
  const retry = jest.fn(async () => undefined);
  const error = new Error('render failed');
  await render(<ErrorBoundary error={error} retry={retry} />);
  expect(screen.getByText('Something went wrong')).toBeTruthy();
  expect(screen.getByText(/saved work is safe/)).toBeTruthy();
  expect(reportError).toHaveBeenCalledWith(error);
  await userEvent.press(screen.getByLabelText('Try again'));
  expect(retry).toHaveBeenCalled();
});
