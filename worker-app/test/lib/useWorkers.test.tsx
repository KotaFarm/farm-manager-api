import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useWorkers, validPin } from '../../src/lib/useWorkers';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: {
    workers: jest.fn(),
    joinCode: jest.fn(),
    addWorker: jest.fn(),
    updateWorker: jest.fn(),
    newJoinCode: jest.fn(),
  },
}));
const mockApi = api as unknown as Record<'workers' | 'joinCode' | 'addWorker' | 'updateWorker' | 'newJoinCode', jest.Mock>;

const ramesh = { id: 'w1', name: 'Ramesh', active: true, lastLoginAt: null, locked: false };
const code = { code: 'QWVW-P8YN', createdAt: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockReset());
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
  mockApi.workers.mockResolvedValue([ramesh]);
  mockApi.joinCode.mockResolvedValue(code);
});

test('loads workers and the farm code for the owner farm', async () => {
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.workers).toEqual([ramesh]));
  expect(result.current.joinCode).toEqual(code);
  expect(result.current.error).toBeNull();
  expect(mockApi.workers).toHaveBeenCalledWith('gtok', 'f1');
  expect(mockApi.joinCode).toHaveBeenCalledWith('gtok', 'f1');
});

test('a Viewer never asks for the farm code', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.workers).toEqual([ramesh]));
  expect(result.current.joinCode).toBeNull();
  expect(mockApi.joinCode).not.toHaveBeenCalled();
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => useWorkers());
  expect(mockApi.workers).not.toHaveBeenCalled();
});

test('no signal is "offline", not an error; a good refresh clears it', async () => {
  mockApi.workers.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
  expect(result.current.workers).toEqual([ramesh]);
});

test('a refused read is an error to show', async () => {
  mockApi.workers.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
  expect(result.current.offline).toBe(false);
});

test('no signal: shows the workers saved last time (but not the farm code)', async () => {
  const first = await renderHook(() => useWorkers());
  await waitFor(() => expect(first.result.current.workers).toEqual([ramesh]));
  await first.unmount();

  mockApi.workers.mockRejectedValue(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.workers).toEqual([ramesh]);
  expect(result.current.joinCode).toBeNull();
});

test('adds a worker (trimmed) and reloads the list', async () => {
  const { result } = await renderHook(() => useWorkers());
  let message: string | null = 'x';
  await act(async () => {
    message = await result.current.addWorker('  Sita ', '2468');
  });
  expect(message).toBeNull();
  expect(mockApi.addWorker).toHaveBeenCalledWith('gtok', 'f1', 'Sita', '2468', undefined, undefined);
});

test('returns the API message when adding fails', async () => {
  mockApi.addWorker.mockRejectedValueOnce(new ApiError('A worker with this name already exists on this farm', 409));
  const { result } = await renderHook(() => useWorkers());
  let message: string | null = null;
  await act(async () => {
    message = await result.current.addWorker('Ramesh', '1234');
  });
  expect(message).toBe('A worker with this name already exists on this farm');
});

test('updates a worker and reloads', async () => {
  const { result } = await renderHook(() => useWorkers());
  await act(async () => {
    expect(await result.current.updateWorker('w1', { active: false })).toBeNull();
  });
  expect(mockApi.updateWorker).toHaveBeenCalledWith('gtok', 'f1', 'w1', { active: false });
});

test('makes a new farm code and shows it', async () => {
  mockApi.newJoinCode.mockResolvedValue({ code: 'NEWC-ODE1', createdAt: '2026-12-02T00:00:00Z' });
  const { result } = await renderHook(() => useWorkers());
  await act(async () => {
    expect(await result.current.newJoinCode()).toBeNull();
  });
  expect(result.current.joinCode?.code).toBe('NEWC-ODE1');
});

test('a worker change that saved is not shown as failed when the list reload fails; a refused new code is', async () => {
  const { result } = await renderHook(() => useWorkers());
  await waitFor(() => expect(result.current.workers).not.toBeNull());
  mockApi.workers.mockRejectedValue(new ApiError('No internet connection', 0));
  await act(async () => {
    expect(await result.current.updateWorker('w1', { pin: '246810' })).toBeNull();
    expect(await result.current.addWorker('Sita', '246810')).toBeNull();
  });
  await waitFor(() => expect(result.current.offline).toBe(true));
  mockApi.newJoinCode.mockRejectedValueOnce(new ApiError('Your role can’t do this.', 403));
  await act(async () => {
    expect(await result.current.newJoinCode()).toBe('Your role can’t do this.');
  });
});

test('new PINs are exactly 6 digits', () => {
  expect(validPin('1234')).toBe(false);
  expect(validPin('12345')).toBe(false);
  expect(validPin('123456')).toBe(true);
  expect(validPin('123')).toBe(false);
  expect(validPin('1234567')).toBe(false);
  expect(validPin('12a4')).toBe(false);
});
