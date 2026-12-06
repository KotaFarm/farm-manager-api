import { ApiError } from '../../src/lib/api';
import { saveThenReload } from '../../src/lib/saveThenReload';

const token = async () => 'tok';

test('a change that saved is never reported as failed because the reload after it failed', async () => {
  const stale = jest.fn();
  const action = jest.fn(async () => undefined);
  const reload = jest.fn(async () => {
    throw new ApiError('No internet connection', 0);
  });
  expect(await saveThenReload(token, action, reload, stale)).toBeNull();
  expect(action).toHaveBeenCalledWith('tok');
  expect(reload).toHaveBeenCalledWith('tok');
  expect(stale).toHaveBeenCalledTimes(1);
});

test('the change’s own refusal is the answer, and nothing is reloaded', async () => {
  const reload = jest.fn();
  const out = await saveThenReload(token, async () => Promise.reject(new ApiError('Name already taken', 409)), reload, jest.fn());
  expect(out).toBe('Name already taken');
  expect(reload).not.toHaveBeenCalled();
  // No token (no signal to refresh Google): also the action's failure.
  expect(await saveThenReload(async () => Promise.reject(new ApiError('No internet connection', 0)), jest.fn(), reload, jest.fn())).toBe('No internet connection');
});

test('saved and reloaded: null, list is fresh', async () => {
  const stale = jest.fn();
  expect(await saveThenReload(token, async () => 1, async () => 2, stale)).toBeNull();
  expect(stale).not.toHaveBeenCalled();
});
