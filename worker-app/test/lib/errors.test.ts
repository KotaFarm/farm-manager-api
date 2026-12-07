const mockInit = jest.fn();
const mockCapture = jest.fn();
jest.mock('@sentry/react-native', () => ({ init: (o: object) => mockInit(o), captureException: (e: unknown) => mockCapture(e) }));

import { dropNetworkNoise, isNetworkNoise, reportError, resetErrorReporting, startErrorReporting } from '../../src/lib/errors';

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
  expect(mockInit).toHaveBeenCalledWith(expect.objectContaining({ dsn: 'https://k@o.ingest.sentry.io/1', sendDefaultPii: false, attachScreenshot: false, beforeSend: dropNetworkNoise }));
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

describe('network failures never reach Sentry (any browser, any path)', () => {
  // Dec 2026 (Sentry KOVANA-APP-3..7): one issue per wording and path, all a phone losing its connection.
  const event = (type: string, value: string) => ({ exception: { values: [{ type, value }] } });

  test.each([
    ['TypeError', 'Failed to fetch'],
    ['TypeError', 'Load failed'],
    ['TypeError', 'Load failed (kovana-farm-api.vercel.app)'],
    ['TypeError', 'NetworkError when attempting to fetch resource.'],
    ['TypeError', 'Network request failed'],
    ['TypeError', 'The network connection was lost.'],
    ['TypeError', 'The Internet connection appears to be offline.'],
    ['TypeError', 'The request timed out.'],
    ['TypeError', 'fetch failed'],
    ['NetworkError', ' A network error occurred.'],
    ['AbortError', 'Fetch is aborted'],
    ['AbortError', 'The user aborted a request.'],
    ['TimeoutError', 'signal timed out'],
    ['AuthRetryableFetchError', 'Failed to fetch'],
    ['Error', 'Network request failed'],
    ['DOMException', 'The operation was aborted.'],
  ])('%s: %s is dropped', (type, value) => {
    expect(isNetworkNoise(type, value)).toBe(true);
    expect(dropNetworkNoise(event(type, value))).toBeNull();
  });

  test('real errors still go, the app\'s confirmed "server refused us" report included', () => {
    for (const [type, value] of [
      ['Error', 'Unreachable: GET /harvests (TypeError: Load failed)'],
      ['TypeError', "Cannot read properties of undefined (reading 'kg')"],
      ['Error', 'Maximum update depth exceeded.'],
      ['RangeError', 'Failed to fetch'],
      [undefined, undefined],
    ] as const) {
      expect(isNetworkNoise(type, value)).toBe(false);
      const e = event(type as string, value as string);
      expect(dropNetworkNoise(e)).toBe(e);
    }
    // A message with no exception, or a network error chained to a real one, still goes.
    expect(dropNetworkNoise({})).toEqual({});
    const mixed = { exception: { values: [{ type: 'TypeError', value: 'Failed to fetch' }, { type: 'Error', value: 'Save broke' }] } };
    expect(dropNetworkNoise(mixed)).toBe(mixed);
  });
});
