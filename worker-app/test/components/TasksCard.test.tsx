import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { TASKS_SHOWN, TasksCard, dueOptions, peopleLine, taskLine } from '../../src/components/TasksCard';
import { todayISO } from '../../src/lib/draft';
import { formatDate, shiftDate } from '../../src/lib/records/format';
import type { TaskItem } from '../../src/lib/useTasks';
import type { TaskView } from '../../src/lib/types';
import { pinToday } from '../mocks/clock';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/components/FeatureTip', () => ({ FeatureTip: () => null }));
jest.mock('../../src/components/PhotoAdd', () => {
  const { Text: T } = require('react-native');
  return {
    PhotoAdd: (p: { photos: unknown[]; onChange: (x: unknown[]) => void }) => (
      <T accessibilityRole="button" onPress={() => p.onChange([...p.photos, { uri: 'file:///p.jpg', mimeType: 'image/jpeg' }])}>
        Add test photo
      </T>
    ),
  };
});

const RAVI = { id: 'u2', name: 'Ravi Kumar' };
const SITA = { id: 'u3', name: 'Sita' };

function task(over: Partial<TaskItem> = {}): TaskItem {
  return {
    id: '5', title: 'Fix the drip line', notes: null, dueOn: null, overdue: false, assignees: [RAVI], mine: false, canChange: true, canFinish: false, done: false, doneOn: null, doneNote: null,
    doneAt: null, doneByLabel: null, photos: [], clientId: null, enteredByLabel: 'Gagan', createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z', version: 1, ...over,
  } as TaskView;
}

const mockTasks = {
  on: true,
  assigns: true,
  tasks: [] as TaskItem[],
  assignees: [RAVI, SITA],
  save: jest.fn(async (..._a: unknown[]): Promise<string | null> => null),
  remove: jest.fn(async (_id: string): Promise<string | null> => null),
  complete: jest.fn(async (..._a: unknown[]): Promise<string | null> => null),
};
jest.mock('../../src/lib/useTasks', () => ({ useTasks: () => mockTasks }));

beforeEach(() => {
  Object.assign(mockTasks, { on: true, assigns: true, tasks: [], assignees: [RAVI, SITA] });
  [mockTasks.save, mockTasks.remove, mockTasks.complete].forEach((m) => m.mockClear());
});

describe('helpers', () => {
  test('people: first names, or the first and how many more', () => {
    expect(peopleLine([RAVI, SITA])).toBe('Ravi, Sita');
    expect(peopleLine([RAVI, SITA, { id: 'x', name: 'Amit' }])).toBe('Ravi +2');
  });

  test('the line under a task', () => {
    expect(taskLine(task({ assignees: [RAVI, SITA], dueOn: '2026-12-10T00:00:00.000Z' }), true)).toMatch(/^Ravi, Sita · by 10 Dec/);
    expect(taskLine(task(), false)).toBe('No date');
    expect(taskLine(task({ done: true, doneOn: '2026-12-05', doneByLabel: 'Sita Devi' }), true)).toMatch(/^Done 5 Dec.* by Sita$/);
    expect(taskLine(task({ done: true, doneOn: null }), true)).toBe('Done ');
    expect(taskLine(task({ done: true, doneOn: '2026-12-05', waiting: true }), true)).toMatch(/waiting for signal$/);
  });

  test('due choices keep a day that is none of the usual ones', () => {
    pinToday();
    expect(dueOptions(null, '2026-12-05').map((o) => o.en)).toEqual(['No date', 'Today', 'Tomorrow', 'In a week']);
    expect(dueOptions('2026-12-06', '2026-12-05')).toHaveLength(4);
    expect(dueOptions('2026-12-20', '2026-12-05').at(-1)).toEqual({ value: '2026-12-20', en: '20 Dec' });
  });
});

describe('TasksCard', () => {
  test('shows nothing to someone who can’t add field work; a Manager with no tasks can add one', async () => {
    mockTasks.on = false;
    await render(<TasksCard />);
    expect(screen.queryByTestId('tasks-card')).toBeNull();
    Object.assign(mockTasks, { on: true, assigns: false });
    await render(<TasksCard />);
    expect(screen.getByText('Your tasks')).toBeOnTheScreen();
    expect(screen.getByText(/No tasks. Tap “\+ Task”/)).toBeOnTheScreen();
  });

  test('a Manager writes a task for themselves: no people to pick', async () => {
    Object.assign(mockTasks, { assigns: false, assignees: [] });
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('+ Task'));
    expect(screen.queryByText('For')).toBeNull();
    await userEvent.type(screen.getByLabelText('Task'), 'Order seeds');
    await userEvent.press(screen.getByText('Add task'));
    expect(mockTasks.save).toHaveBeenCalledWith(null, { title: 'Order seeds', notes: null, dueOn: null });
  });

  test('a Manager changes a task they wrote', async () => {
    Object.assign(mockTasks, { assigns: false, assignees: [], tasks: [task({ mine: true, canFinish: true, canChange: true, done: true, doneOn: '2026-12-05' })] });
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('Done (1)'));
    await userEvent.press(screen.getByTestId('task-5'));
    await userEvent.press(screen.getByText('Open again'));
    expect(mockTasks.save).toHaveBeenCalledWith('5', { reopen: true });
    mockTasks.tasks = [task({ mine: true, canFinish: true, canChange: true })];
    await render(<TasksCard />);
    await userEvent.press(screen.getByTestId('task-5'));
    await userEvent.press(screen.getByTestId('sheet-edit'));
    await userEvent.press(screen.getByText('Save'));
    expect(mockTasks.save).toHaveBeenLastCalledWith('5', { title: 'Fix the drip line', notes: null, dueOn: null });
  });

  test('an Owner with no tasks is told how to give one', async () => {
    await render(<TasksCard />);
    expect(screen.getByText('Tasks')).toBeOnTheScreen();
    expect(screen.getByText(/No open tasks/)).toBeOnTheScreen();
  });

  test('an Owner gives a task to one or more Managers, with a day', async () => {
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('+ Task'));
    expect(screen.getByText('New task')).toBeOnTheScreen();
    await userEvent.press(screen.getByText('Give task'));
    expect(screen.getByText('Write what needs doing.')).toBeOnTheScreen();
    await userEvent.type(screen.getByLabelText('Task'), ' Weed rows 1-4 ');
    await userEvent.press(screen.getByText('Give task'));
    expect(screen.getByText('Pick who it is for.')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('task-person-u2'));
    await userEvent.press(screen.getByTestId('task-person-u3'));
    await userEvent.press(screen.getByTestId('task-person-u3'));
    await userEvent.press(screen.getByLabelText('Do by Tomorrow'));
    await userEvent.type(screen.getByLabelText('Task details'), 'before the rain');
    await userEvent.press(screen.getByText('Give task'));
    expect(mockTasks.save).toHaveBeenCalledWith(null, { title: 'Weed rows 1-4', notes: 'before the rain', assigneeIds: ['u2'], dueOn: shiftDate(todayISO(), 1) });
    expect(screen.queryByText('New task')).toBeNull();
  });

  test('with one Manager they are picked already; with none, it says how to add one', async () => {
    mockTasks.assignees = [RAVI];
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('+ Task'));
    await userEvent.type(screen.getByLabelText('Task'), 'Weed');
    await userEvent.press(screen.getByText('Give task'));
    expect(mockTasks.save).toHaveBeenCalledWith(null, { title: 'Weed', notes: null, assigneeIds: ['u2'], dueOn: null });

    mockTasks.assignees = [];
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('+ Task'));
    expect(screen.getByText(/No Managers yet/)).toBeOnTheScreen();
    await userEvent.press(screen.getByText('Cancel'));
    expect(screen.queryByText('New task')).toBeNull();
  });

  test('a refusal stays on the form with the reason', async () => {
    mockTasks.save.mockResolvedValueOnce('Tasks can be given only to Managers and Owners of this farm.');
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('+ Task'));
    await userEvent.type(screen.getByLabelText('Task'), 'Weed');
    await userEvent.press(screen.getByTestId('task-person-u2'));
    await userEvent.press(screen.getByText('Give task'));
    expect(screen.getByText(/only to Managers and Owners/)).toBeOnTheScreen();
  });

  test('an Owner opens a task, changes it, or deletes it', async () => {
    // Ten days ahead: never Today / Tomorrow / In a week, whatever day the test runs.
    const due = shiftDate(todayISO(), 10);
    mockTasks.tasks = [task({ assignees: [RAVI, SITA], dueOn: `${due}T00:00:00.000Z`, notes: 'pump side' })];
    await render(<TasksCard />);
    expect(screen.getByText(`Ravi, Sita · by ${formatDate(due)}`)).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('task-5'));
    expect(screen.getByText('Ravi Kumar, Sita')).toBeOnTheScreen();
    expect(screen.getByText('pump side')).toBeOnTheScreen();
    expect(screen.queryByText('Mark done')).toBeNull();
    await userEvent.press(screen.getByTestId('sheet-edit'));
    expect(screen.getByText('Change task')).toBeOnTheScreen();
    expect(screen.getByLabelText(`Do by ${formatDate(due)}`)).toBeOnTheScreen();
    await userEvent.press(screen.getByText('Cancel'));
    expect(screen.getByTestId('record-details')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('sheet-edit'));
    await userEvent.press(screen.getByLabelText('Do by No date'));
    await userEvent.press(screen.getByText('Save'));
    expect(mockTasks.save).toHaveBeenCalledWith('5', { title: 'Fix the drip line', notes: 'pump side', assigneeIds: ['u2', 'u3'], dueOn: null });

    await userEvent.press(screen.getByTestId('task-5'));
    await userEvent.press(screen.getByTestId('sheet-edit'));
    await userEvent.press(screen.getByLabelText('Delete'));
    await userEvent.press(screen.getByLabelText('Yes, delete'));
    expect(mockTasks.remove).toHaveBeenCalledWith('5');
  });

  test('a done task shows who and when, its photo, and can be opened again', async () => {
    mockTasks.tasks = [task({ done: true, doneOn: '2026-12-05', doneByLabel: 'Ravi Kumar', doneNote: 'all good', photos: [{ url: 'https://s/p.jpg', caption: null, takenAt: null }] })];
    await render(<TasksCard />);
    expect(screen.getByText(/No open tasks/)).toBeOnTheScreen();
    expect(screen.queryByTestId('task-5')).toBeNull();
    await userEvent.press(screen.getByText('Done (1)'));
    await userEvent.press(screen.getByTestId('task-5'));
    expect(screen.getByText('all good')).toBeOnTheScreen();
    expect(screen.getByTestId('detail-photos')).toBeOnTheScreen();
    await userEvent.press(screen.getByText('Open again'));
    expect(mockTasks.save).toHaveBeenCalledWith('5', { reopen: true });
  });

  test('a Manager whose tasks are all done is told so', async () => {
    Object.assign(mockTasks, { assigns: false, tasks: [task({ mine: true, canFinish: true, done: true, doneOn: '2026-12-05' })] });
    await render(<TasksCard />);
    expect(screen.getByText('All done.')).toBeOnTheScreen();
  });

  test('a done still waiting for signal can’t be changed yet', async () => {
    mockTasks.tasks = [task({ done: true, doneOn: '2026-12-05', waiting: true })];
    await render(<TasksCard />);
    await userEvent.press(screen.getByText('Done (1)'));
    expect(screen.getByText(/waiting for signal/)).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('task-5'));
    expect(screen.queryByTestId('sheet-edit')).toBeNull();
    expect(screen.queryByText('Open again')).toBeNull();
    await userEvent.press(screen.getByText('Hide done (1)'));
  });

  test('an Owner marks a task they gave done; no Done where the API says no', async () => {
    mockTasks.tasks = [task({ canFinish: true }), task({ id: '6', title: 'Not yours' })];
    await render(<TasksCard />);
    expect(screen.queryByTestId('task-done-6')).toBeNull();
    await userEvent.press(screen.getByTestId('task-done-5'));
    await userEvent.press(screen.getByText('Add test photo'));
    await userEvent.press(screen.getByLabelText('Mark done'));
    expect(mockTasks.complete).toHaveBeenCalledWith(mockTasks.tasks[0], expect.objectContaining({ doneOn: todayISO() }));
    // A little success moment, gone by itself (Gagan: "show little animation of success").
    expect(screen.getByTestId('task-done-burst')).toBeOnTheScreen();
    expect(screen.getByText('Done! 👏')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId('task-done-burst')).toBeNull(), { timeout: 3000 });
  });

  test('long lists: the first few, then Show all', async () => {
    mockTasks.tasks = Array.from({ length: TASKS_SHOWN + 2 }, (_, i) => task({ id: String(i), title: `Task ${i}` }));
    await render(<TasksCard />);
    expect(screen.getAllByText(/^Task \d$/)).toHaveLength(TASKS_SHOWN);
    await userEvent.press(screen.getByText(`Show all (${TASKS_SHOWN + 2})`));
    expect(screen.getAllByText(/^Task \d$/)).toHaveLength(TASKS_SHOWN + 2);
  });

  test('a Manager marks their task done with the day and a photo', async () => {
    Object.assign(mockTasks, { assigns: false, assignees: [], tasks: [task({ mine: true, canFinish: true, canChange: false, dueOn: '2026-01-01', overdue: true })] });
    await render(<TasksCard />);
    expect(screen.getByText('Your tasks')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('task-5'));
    expect(screen.queryByTestId('sheet-edit')).toBeNull();
    await userEvent.press(screen.getByLabelText('Close form'));
    await userEvent.press(screen.getByTestId('task-done-5'));
    expect(screen.getAllByText('Mark done').length).toBeGreaterThan(0);
    await userEvent.press(screen.getByLabelText('Mark done'));
    expect(screen.getByText('Add a photo of the finished work.')).toBeOnTheScreen();
    await userEvent.press(screen.getByText('Add test photo'));
    await userEvent.type(screen.getByLabelText('Done note'), 'fixed');
    await userEvent.press(screen.getByLabelText('Mark done'));
    expect(mockTasks.complete).toHaveBeenCalledWith(mockTasks.tasks[0], { doneOn: todayISO(), note: 'fixed', photos: [{ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }] });
  });

  test('from the open task too, and Cancel goes back to it', async () => {
    Object.assign(mockTasks, { assigns: false, tasks: [task({ mine: true, canFinish: true })] });
    await render(<TasksCard />);
    await userEvent.press(screen.getByTestId('task-5'));
    await userEvent.press(screen.getByTestId('task-mark-done'));
    await userEvent.press(screen.getByText('Cancel'));
    expect(screen.getByTestId('task-mark-done')).toBeOnTheScreen();
    await userEvent.press(screen.getByLabelText('Close form'));
    expect(screen.queryByTestId('record-details')).toBeNull();
  });
});

// Keep Text imported for the PhotoAdd stand-in's JSX.
void Text;

// pinToday() fakes Date for one test; put the real clock back after each.
afterEach(() => jest.useRealTimers());
