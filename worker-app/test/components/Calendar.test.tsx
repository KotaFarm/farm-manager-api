import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { CalendarSheet, monthGrid, shiftMonth } from '../../src/components/Calendar';

test('monthGrid starts weeks on Monday and lists every day', () => {
  // 1 December 2026 is a Tuesday: one gap before it.
  const dec = monthGrid('2026-12');
  expect(dec[0]).toBeNull();
  expect(dec[1]).toBe('2026-12-01');
  expect(dec).toHaveLength(32);
  expect(dec.at(-1)).toBe('2026-12-31');
  // 1 February 2027 is a Monday: no gap; 28 days.
  expect(monthGrid('2027-02')).toEqual(Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`));
  // 1 November 2026 is a Sunday: six gaps.
  expect(monthGrid('2026-11').slice(0, 7)).toEqual([null, null, null, null, null, null, '2026-11-01']);
});

test('shiftMonth crosses years', () => {
  expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  expect(shiftMonth('2026-05', 0)).toBe('2026-05');
});

describe('CalendarSheet', () => {
  const base = { value: '2026-12-03', max: '2026-12-05', onPick: jest.fn(), onClose: jest.fn() };

  test('hidden: draws nothing', async () => {
    await render(<CalendarSheet {...base} visible={false} />);
    expect(screen.queryByTestId('calendar')).toBeNull();
  });

  test('opens on the picked month; days after today and months ahead are off', async () => {
    const user = userEvent.setup();
    const onPick = jest.fn();
    await render(<CalendarSheet {...base} visible onPick={onPick} />);
    expect(screen.getByRole('header', { name: 'December 2026' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '2026-12-03' })).toBeSelected();
    expect(screen.getByRole('button', { name: '2026-12-06' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Month after' })).toBeDisabled();
    await user.press(screen.getByRole('button', { name: '2026-12-06' }));
    expect(onPick).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: '2026-12-05' }));
    expect(onPick).toHaveBeenCalledWith('2026-12-05');
  });

  test('moves between months', async () => {
    const user = userEvent.setup();
    await render(<CalendarSheet {...base} visible />);
    await user.press(screen.getByRole('button', { name: 'Month before' }));
    expect(screen.getByRole('header', { name: 'November 2026' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Month after' }));
    expect(screen.getByRole('header', { name: 'December 2026' })).toBeOnTheScreen();
  });

  test('with no date yet it opens on the month of today; back and the backdrop close it', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    await render(<CalendarSheet {...base} value="" visible onClose={onClose} />);
    expect(screen.getByRole('header', { name: 'December 2026' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Close calendar' }));
    fireEvent(screen.getByTestId('calendar'), 'requestClose');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
