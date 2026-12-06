import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { enqueue, ownerMark, type PendingEntry } from '../../src/lib/outbox';
import { pendingTaskDones, sortTasks, useTasks, withPending, type TaskItem } from '../../src/lib/useTasks';
import type { TaskView } from '../../src/lib/types';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/device', () => ({ newClientId: () => 'client-12345' }));
jest.mock('../../src/lib/api', () => ({
  ...jest.requireActual('../../src/lib/api'),
  api: { tasks: jest.fn(), addTask: jest.fn(), updateTask: jest.fn(), deleteTask: jest.fn(), completeTask: jest.fn(), signPhotoUpload: jest.fn() },
}));
const mockApi = api as unknown as Record<'tasks' | 'addTask' | 'updateTask' | 'deleteTask' | 'completeTask' | 'signPhotoUpload', jest.Mock>;

export function task(over: Partial<TaskView> = {}): TaskView {
  return {
    id: '5', title: 'Fix the drip line', notes: null, dueOn: null, assignees: [{ id: 'u2', name: 'Ravi Kumar' }], mine: false,
    done: false, doneOn: null, doneNote: null, doneAt: null, doneByLabel: null, photos: [], clientId: null, enteredByLabel: 'Gagan',
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', version: 1, ...over,
  };
}

const doneEntry = (id: string, note?: string): PendingEntry => ({
  kind: 'task-done', id, label: 'x', payload: { clientId: `c${id}`, doneOn: '2026-12-05', ...(note ? { note } : {}) }, photos: [], queuedAt: 'x', farmId: 'f1', by: ownerMark('f1'),
});

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.values(mockApi).forEach((m) => m.mockReset());
  mockApi.tasks.mockResolvedValue({ data: [task(), task({ id: '6', mine: true })], assignees: [{ id: 'u2', name: 'Ravi Kumar' }] });
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

describe('helpers', () => {
  test('a done saved on the phone shows at once, marked waiting; the server’s done wins', () => {
    const pending = new Map([['5', doneEntry('5', 'ok') as never], ['7', doneEntry('7') as never]]);
    const out = withPending([task(), task({ id: '6' }), task({ id: '7', done: true, doneOn: '2026-12-04' })], pending);
    expect(out[0]).toMatchObject({ done: true, doneOn: '2026-12-05', doneNote: 'ok', waiting: true });
    expect(out[1].done).toBe(false);
    expect(out[2]).toMatchObject({ doneOn: '2026-12-04' });
    expect(out[2].waiting).toBeUndefined();
    expect(withPending([task()], new Map([['5', doneEntry('5') as never]]))[0].doneNote).toBeNull();
  });

  test('open first (soonest day, then newest), then done (latest first)', () => {
    const list: TaskItem[] = [
      task({ id: 'a', done: true, doneOn: '2026-12-01' }),
      task({ id: 'b', createdAt: '2026-12-02' }),
      task({ id: 'c', dueOn: '2026-12-09' }),
      task({ id: 'd', done: true, doneOn: '2026-12-03' }),
      task({ id: 'e', dueOn: '2026-12-07' }),
      task({ id: 'f', createdAt: '2026-12-03' }),
      task({ id: 'g', done: true, doneOn: '2026-12-03', createdAt: '2026-12-02' }),
      task({ id: 'h', done: true, doneOn: null }),
    ];
    expect(sortTasks(list).map((t) => t.id)).toEqual(['e', 'c', 'f', 'b', 'g', 'd', 'a', 'h']);
    const noDays = [task({ id: 'x', done: true, doneOn: null }), task({ id: 'y', done: true, doneOn: '2026-12-01' })];
    expect(sortTasks(noDays).map((t) => t.id)).toEqual(['y', 'x']);
    expect(sortTasks([...noDays].reverse()).map((t) => t.id)).toEqual(['y', 'x']);
  });

  test('finds tasks marked done that wait on this phone', async () => {
    await enqueue(doneEntry('5'));
    await enqueue({ ...doneEntry('8'), by: ownerMark('other') });
    expect([...(await pendingTaskDones('f1')).keys()]).toEqual(['5']);
  });
});

describe('useTasks', () => {
  test('an Owner gets every task and who they can give one to', async () => {
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(2));
    expect(result.current).toMatchObject({ on: true, assigns: true, loaded: true, assignees: [{ id: 'u2', name: 'Ravi Kumar' }] });
    expect(mockApi.tasks).toHaveBeenCalledWith('gtok', 'f1');
  });

  test('a Manager sees only tasks given to them, and nobody to assign', async () => {
    ownerState.farm = managerFarm;
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.tasks.map((t) => t.id)).toEqual(['6']);
    expect(result.current.assignees).toEqual([]);
    expect(result.current.assigns).toBe(false);
  });

  test('someone who can’t add field work asks for nothing', async () => {
    ownerState.farm = { ...ownerFarm, role: 'viewer', permissions: undefined };
    const { result } = await renderHook(() => useTasks());
    expect(result.current.on).toBe(false);
    expect(mockApi.tasks).not.toHaveBeenCalled();
  });

  test('no signal: offline, keeps trying; a refusal is an error', async () => {
    mockApi.tasks.mockRejectedValueOnce(new ApiError('No internet connection', 0));
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.offline).toBe(true));
    await act(() => result.current.refresh());
    expect(result.current.offline).toBe(false);
    mockApi.tasks.mockRejectedValueOnce(new ApiError('Not allowed', 403));
    await act(() => result.current.refresh());
    expect(result.current.error).toBe('Not allowed');
  });

  test('writes, changes and deletes straight to the API, and says why when refused', async () => {
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    mockApi.addTask.mockResolvedValue(task());
    expect(await act(() => result.current.save(null, { title: 'Weed', assigneeIds: ['u2'] }))).toBeNull();
    expect(mockApi.addTask).toHaveBeenCalledWith('gtok', 'f1', { title: 'Weed', assigneeIds: ['u2'], clientId: 'client-12345' });
    mockApi.updateTask.mockRejectedValueOnce(new ApiError('Tasks can be given only to Managers', 400));
    expect(await act(() => result.current.save('5', { reopen: true }))).toBe('Tasks can be given only to Managers');
    mockApi.updateTask.mockResolvedValueOnce(task());
    expect(await act(() => result.current.save('5', { reopen: true }))).toBeNull();
    expect(mockApi.updateTask).toHaveBeenLastCalledWith('gtok', 'f1', '5', { reopen: true });
    mockApi.deleteTask.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError('Task not found', 404));
    expect(await act(() => result.current.remove('5'))).toBeNull();
    expect(await act(() => result.current.remove('5'))).toBe('Task not found');
  });

  test('marking done saves on the phone and sends it with the photo; the task shows done at once', async () => {
    ownerState.farm = managerFarm;
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    mockApi.completeTask.mockRejectedValue(new ApiError('No internet connection', 0));
    const photo = { uri: 'file:///p.jpg', mimeType: 'image/jpeg', uploadedUrl: 'https://s/p.jpg' };
    expect(await act(() => result.current.complete(task({ id: '6', mine: true }), { doneOn: '2026-12-05', note: ' fixed ', photos: [photo] }))).toBeNull();
    expect(mockApi.completeTask).toHaveBeenCalledWith('gtok', 'f1', '6', { doneOn: '2026-12-05', note: 'fixed', photos: [{ url: 'https://s/p.jpg', source: 'SUPABASE' }] });
    expect(result.current.tasks[0]).toMatchObject({ id: '6', done: true, waiting: true });
  });

  test('a done without a note sends none', async () => {
    const { result } = await renderHook(() => useTasks());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    mockApi.completeTask.mockResolvedValue(task({ done: true }));
    await act(() => result.current.complete(task(), { doneOn: '2026-12-05', note: ' ', photos: [] }));
    expect(mockApi.completeTask).toHaveBeenCalledWith('gtok', 'f1', '5', { doneOn: '2026-12-05' });
  });
});
