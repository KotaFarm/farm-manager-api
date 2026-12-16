import { render, screen, userEvent } from '@testing-library/react-native';
import { LatestUpdates, tasksPillText, updateLine, updatePath } from '../../src/components/LatestUpdates';
import { todayISO } from '../../src/lib/draft';
import type { TasksAnswer, TodayUpdate } from '../../src/lib/types';
import { router } from '../mocks/expo-router';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/components/FeatureTip', () => ({ FeatureTip: () => null }));

const u = (over: Partial<TodayUpdate> = {}): TodayUpdate => ({
  id: 'harvest:5', kind: 'harvest', date: todayISO(), at: new Date().toISOString(), title: 'Okra · 12 kg', by: 'Ramesh',
  amountInr: null, photo: null, entryId: '5', photoKind: null, ...over,
});

describe('LatestUpdates', () => {
  test('each kind opens its place', () => {
    expect(updatePath(u())).toBe('/harvests');
    expect(updatePath(u({ kind: 'sale', entryId: '7' }))).toBe('/sales?sale=7');
    expect(updatePath(u({ kind: 'sale', entryId: null }))).toBe('/sales?sale=');
    expect(updatePath(u({ kind: 'work' }))).toBe('/work');
    expect(updatePath(u({ kind: 'photo' }))).toBe('/photos');
    expect(updatePath(u({ kind: 'task-done' }))).toBe('/tasks');
    expect(updatePath(u({ kind: 'task-new' }))).toBe('/tasks');
  });

  test('today shows the time; an earlier day shows the day too; who when known', () => {
    // India times, whatever the phone's zone: 12:10 UTC is 5:40 PM in India.
    const now = new Date('2026-12-16T12:30:00Z');
    const at = '2026-12-16T12:10:00Z';
    expect(updateLine(u({ date: todayISO(now), at }), now)).toMatch(/^5:40 PM( IST)? · Ramesh$/);
    const earlier = '2026-12-15T03:35:00Z';
    expect(updateLine(u({ date: '2026-12-15', at: earlier, by: null }), now)).toMatch(/^15 Dec, 9:05 AM/);
  });

  test('a photo line shows its picture; task lines say what happened; tapping opens it', async () => {
    const user = userEvent.setup();
    await render(
      <LatestUpdates
        updates={[
          u({ photo: 'https://p/h.jpg' }),
          u({ id: 'task-done:1', kind: 'task-done', title: 'Order neem cake', by: 'Sita', entryId: '1' }),
          u({ id: 'task-new:2', kind: 'task-new', title: 'Fence north', by: 'Gagan', entryId: '2' }),
        ]}
      />,
    );
    expect(screen.getByLabelText('Harvest photo')).toBeOnTheScreen();
    expect(screen.getByText('Task done · Order neem cake')).toBeOnTheScreen();
    expect(screen.getByText('New task · Fence north')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Task done: Order neem cake' }));
    expect(router.push).toHaveBeenLastCalledWith('/tasks');
  });
});

describe('tasksPillText', () => {
  const answer = (data: object[]) => ({ data, assignees: [] }) as unknown as TasksAnswer;
  test('open tasks and late ones; nothing when tasks are not for this person', () => {
    expect(tasksPillText(null)).toBeNull();
    expect(tasksPillText(undefined)).toBeNull();
    expect(tasksPillText(answer([]))).toEqual({ text: 'Tasks', late: 0 });
    expect(tasksPillText(answer([{ done: false, overdue: true }, { done: true, overdue: false }]))).toEqual({ text: '1 task', late: 1 });
  });
});
