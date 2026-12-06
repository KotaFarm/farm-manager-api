import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { looksLikeEmail, usePeople } from '../../src/lib/usePeople';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: {
    people: jest.fn(),
    workers: jest.fn(),
    inviteWorker: jest.fn(),
    setWorkerRole: jest.fn(),
    invitePerson: jest.fn(),
    updateInvite: jest.fn(),
    removeInvite: jest.fn(),
    updatePerson: jest.fn(),
    removePerson: jest.fn(),
  },
}));
type Fn = 'people' | 'workers' | 'inviteWorker' | 'setWorkerRole' | 'invitePerson' | 'updateInvite' | 'removeInvite' | 'updatePerson' | 'removePerson';
const mockApi = api as unknown as Record<Fn, jest.Mock>;
const list = { members: [], invites: [] };

beforeEach(() => {
  Object.values(mockApi).forEach((f) => f.mockReset().mockResolvedValue(undefined));
  mockApi.people.mockResolvedValue(list);
  mockApi.workers.mockResolvedValue([]);
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('loads the people of the owner farm', async () => {
  const { result } = await renderHook(() => usePeople());
  await waitFor(() => expect(result.current.people).toEqual(list));
  expect(mockApi.people).toHaveBeenCalledWith('gtok', 'f1');
  expect(mockApi.workers).toHaveBeenCalledWith('gtok', 'f1');
  expect(result.current.workers).toEqual([]);
  expect(result.current.error).toBeNull();
});

test('does nothing while signed out', async () => {
  ownerState.farm = null;
  await renderHook(() => usePeople());
  expect(mockApi.people).not.toHaveBeenCalled();
});

test('each action calls the API, then reloads the list', async () => {
  const { result } = await renderHook(() => usePeople());
  await waitFor(() => expect(result.current.people).toEqual(list));
  const access = { role: 'manager' as const };
  expect(await act(() => result.current.invite(' a@b.co ', access))).toBeNull();
  expect(mockApi.invitePerson).toHaveBeenCalledWith('gtok', 'f1', 'a@b.co', access);
  await act(() => result.current.updateInvite('8', access));
  expect(mockApi.updateInvite).toHaveBeenCalledWith('gtok', 'f1', '8', access);
  await act(() => result.current.removeInvite('8'));
  expect(mockApi.removeInvite).toHaveBeenCalledWith('gtok', 'f1', '8');
  await act(() => result.current.updatePerson('2', access));
  expect(mockApi.updatePerson).toHaveBeenCalledWith('gtok', 'f1', '2', access);
  await act(() => result.current.removePerson('2'));
  expect(mockApi.removePerson).toHaveBeenCalledWith('gtok', 'f1', '2');
  await act(() => result.current.inviteWorker(' r@gmail.com ', { name: 'Ramesh' }));
  expect(mockApi.inviteWorker).toHaveBeenCalledWith('gtok', 'f1', 'r@gmail.com', { name: 'Ramesh' });
  await act(() => result.current.setWorkerRole('w1', access));
  expect(mockApi.setWorkerRole).toHaveBeenCalledWith('gtok', 'f1', 'w1', access);
  expect(mockApi.people).toHaveBeenCalledTimes(8);
  expect(mockApi.workers).toHaveBeenCalledTimes(8);
});

test('returns the error message when something fails', async () => {
  mockApi.people.mockRejectedValueOnce(new ApiError('Not allowed', 403));
  const { result } = await renderHook(() => usePeople());
  await waitFor(() => expect(result.current.error).toBe('Not allowed'));
  expect(result.current.offline).toBe(false);
  mockApi.removePerson.mockRejectedValueOnce(new ApiError("You can't remove yourself.", 403));
  expect(await act(() => result.current.removePerson('1'))).toBe("You can't remove yourself.");
});

test('a saved change is not reported as failed when only the reload fails', async () => {
  const { result } = await renderHook(() => usePeople());
  await waitFor(() => expect(result.current.people).toEqual(list));
  // The role change worked; the list reload after it got no answer.
  mockApi.people.mockRejectedValueOnce(new ApiError('No internet connection', 0)).mockRejectedValueOnce(new ApiError('No internet connection', 0));
  expect(await act(() => result.current.setWorkerRole('w1', { role: 'manager' }))).toBeNull();
  // The screen still says the list couldn't be refreshed, and retries it.
  await waitFor(() => expect(result.current.offline).toBe(true));
});

test('looksLikeEmail', () => {
  expect(looksLikeEmail(' a@b.co ')).toBe(true);
  expect(looksLikeEmail('a@b')).toBe(false);
  expect(looksLikeEmail('')).toBe(false);
});

test('no signal: shows the people saved last time, calmly; a good refresh clears it', async () => {
  const first = await renderHook(() => usePeople());
  await waitFor(() => expect(first.result.current.people).not.toBeNull());
  const saved = first.result.current.people;
  await first.unmount();

  mockApi.people.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => usePeople());
  await waitFor(() => expect(result.current.offline).toBe(true));
  expect(result.current.error).toBeNull();
  expect(result.current.people).toEqual(saved);
  await act(() => result.current.refresh());
  expect(result.current.offline).toBe(false);
});
