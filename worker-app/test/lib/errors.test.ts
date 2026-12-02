const mockInit = jest.fn();
const mockCapture = jest.fn();
jest.mock('@sentry/react-native', () => ({ init: (o: object) => mockInit(o), captureException: (e: unknown) => mockCapture(e) }));

import { reportError, resetErrorReporting, startErrorReporting } from '../../src/lib/errors';

beforeEach(() => {
  resetErrorReporting();
  mockInit.mockReset();
  mockCapture.mockReset();
});

test('off without a DSN: Sentry is never loaded and nothing is sent', async () => {
  expect(await startErrorReporting('')).toBeNull();
  await reportError(new Error('x'));
  expect(mockInit).not.toHaveBeenCalled();
  expect(mockCapture).not.toHaveBeenCalled();
});

test('with a DSN: starts once, without personal data, and sends errors', async () => {
  await startErrorReporting('https://k@o.ingest.sentry.io/1');
  await startErrorReporting('https://k@o.ingest.sentry.io/1');
  expect(mockInit).toHaveBeenCalledTimes(1);
  expect(mockInit).toHaveBeenCalledWith(expect.objectContaining({ dsn: 'https://k@o.ingest.sentry.io/1', sendDefaultPii: false, attachScreenshot: false }));
  const err = new Error('boom');
  await reportError(err);
  expect(mockCapture).toHaveBeenCalledWith(err);
});

test('reporting never throws, even if Sentry fails to load or send', async () => {
  mockInit.mockImplementation(() => {
    throw new Error('no native module');
  });
  expect(await startErrorReporting('dsn')).toBeNull();
  resetErrorReporting();
  mockInit.mockReset();
  await startErrorReporting('dsn');
  mockCapture.mockImplementation(() => {
    throw new Error('offline');
  });
  await expect(reportError(new Error('x'))).resolves.toBeUndefined();
});
