import { render, screen, userEvent } from '@testing-library/react-native';
import { AddButton, Chips, DateField, EditorActions, Field, GroupCard, Hint, Input, PickChips, RecordCard, EntryCard, entryLine, SearchBox, Segmented, SyncBar, Thumbs } from '../../src/components/records';
import { todayISO } from '../../src/lib/draft';
import { shiftDate } from '../../src/lib/records/format';

const bar = { syncing: false, waiting: 0, refused: 0, online: true, syncedAt: null, onPress: jest.fn() };

describe('SyncBar', () => {
  test.each([
    [{ syncing: true, waiting: 2 }, /Sending 2 changes/],
    [{ syncing: true, waiting: 1 }, /Sending 1 change…/],
    [{ waiting: 3, online: false }, /3 saved on phone · will send when online/],
    [{ waiting: 1 }, /1 waiting to send/],
    [{ online: false }, /Offline · showing saved copy$/],
    [{ online: false, syncedAt: new Date().toISOString() }, /Offline · showing saved copy \(just now\)/],
    [{ refused: 1 }, /not accepted\. Open them to fix/],
  ])('%o', async (over, text) => {
    await render(<SyncBar {...bar} {...over} />);
    expect(screen.getByText(text)).toBeOnTheScreen();
  });

  test.each([{}, { syncing: true }, { syncedAt: new Date().toISOString() }])('all well %o: no bar (the header dot says so)', async (over) => {
    await render(<SyncBar {...bar} {...over} />);
    expect(screen.queryByTestId('sync-bar')).toBeNull();
  });

  test('shows refused changes and refreshes on tap', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    await render(<SyncBar {...bar} refused={2} onPress={onPress} />);
    expect(screen.getByText('2 not accepted')).toBeOnTheScreen();
    await user.press(screen.getByTestId('sync-bar'));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('pickers', () => {
  test('chips pick one; allowClear clears; counts show; owner chips are English only', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const opts = [{ value: 'a', en: 'A', hi: 'ए', count: 3 }, { value: 'b', en: 'B' }];
    const { rerender } = await render(<Chips options={opts} value="a" onChange={onChange} allowClear />);
    expect(screen.queryByText('ए', { exact: false })).toBeNull();
    expect(screen.getByText('3', { exact: false })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'A' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    await rerender(<Chips options={opts} value="a" onChange={onChange} row />);
    await user.press(screen.getByRole('button', { name: 'A' }));
    expect(onChange).toHaveBeenLastCalledWith('a');
    await user.press(screen.getByRole('button', { name: 'B' }));
    expect(onChange).toHaveBeenLastCalledWith('b');
  });

  test('long lists show the usual ones first, the rest behind "All"', async () => {
    const user = userEvent.setup();
    const opts = Array.from({ length: 12 }, (_, i) => ({ value: String(i), en: `Crop ${i}` }));
    const onChange = jest.fn();
    const { rerender } = await render(<PickChips options={opts} value="11" ranked={['5', '3']} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Crop 11' })).toBeOnTheScreen(); // chosen stays visible
    expect(screen.getByRole('button', { name: 'Crop 5' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Crop 10' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'More (12)' }));
    expect(screen.getByRole('button', { name: 'Crop 10' })).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Fewer' }));
    expect(screen.queryByRole('button', { name: 'Crop 10' })).toBeNull();
    await rerender(<PickChips options={opts.slice(0, 3)} value={null} onChange={onChange} />);
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
  });

  test('the whole long list can be searched', async () => {
    const user = userEvent.setup();
    const opts = Array.from({ length: 12 }, (_, i) => ({ value: String(i), en: `Crop ${i}`, hi: i === 4 ? 'भिंडी' : null }));
    await render(<PickChips label="Crop" options={opts} value="1" onChange={jest.fn()} />);
    expect(screen.queryByLabelText('Search crop')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'More (12)' }));
    await user.type(screen.getByLabelText('Search crop'), 'crop 1');
    expect(screen.getByRole('button', { name: 'Crop 10' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Crop 2' })).toBeNull();
    await user.clear(screen.getByLabelText('Search crop'));
    await user.type(screen.getByLabelText('Search crop'), 'भिंडी');
    expect(screen.getByRole('button', { name: 'Crop 4' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Crop 1' })).toBeNull(); // the chosen one isn't forced in while searching
    await user.clear(screen.getByLabelText('Search crop'));
    await user.type(screen.getByLabelText('Search crop'), 'zz');
    expect(screen.getByText('Nothing matches')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Fewer' }));
    expect(screen.queryByLabelText('Search crop')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'More (12)' }));
    expect(screen.getByLabelText('Search crop').props.value).toBe('');
  });

  test('a list with no label searches "list"', async () => {
    const opts = Array.from({ length: 12 }, (_, i) => ({ value: String(i), en: `Field ${i}` }));
    await render(<PickChips options={opts} value={null} onChange={jest.fn()} />);
    await userEvent.setup().press(screen.getByRole('button', { name: 'More (12)' }));
    expect(screen.getByLabelText('Search list')).toBeOnTheScreen();
  });

  test('date field: arrows, today / yesterday, optional no date', async () => {
    const user = userEvent.setup();
    const today = todayISO();
    const onChange = jest.fn();
    const { rerender } = await render(<DateField value={today} onChange={onChange} />);
    expect(screen.getByTestId('date-value')).toHaveTextContent(/Today/);
    await user.press(screen.getByRole('button', { name: 'Day before' }));
    expect(onChange).toHaveBeenLastCalledWith(shiftDate(today, -1));
    await user.press(screen.getByRole('button', { name: 'Day after' }));
    expect(onChange).toHaveBeenCalledTimes(1); // no future dates
    await rerender(<DateField value={shiftDate(today, -1)} onChange={onChange} />);
    expect(screen.getByTestId('date-value')).toHaveTextContent(/Yesterday/);
    await user.press(screen.getByRole('button', { name: 'Day after' }));
    expect(onChange).toHaveBeenLastCalledWith(today);
    await user.press(screen.getByRole('button', { name: 'Yesterday' }));
    expect(onChange).toHaveBeenLastCalledWith(shiftDate(today, -1));
    await rerender(<DateField value="2026-01-05" onChange={onChange} optional />);
    expect(screen.getByTestId('date-value')).not.toHaveTextContent(/Today|Yesterday/);
    await user.press(screen.getByRole('button', { name: 'No date' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    await rerender(<DateField value="" onChange={onChange} optional />);
    expect(screen.getByTestId('date-value')).toHaveTextContent('No date');
    // Tapping the chosen "No date" chip again keeps it empty.
    await user.press(screen.getByRole('button', { name: 'No date' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  test('tapping the date opens a calendar; a day picked there is used, and closing keeps the date', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    const today = todayISO();
    const lastMonth = shiftDate(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
    await render(<DateField value={today} onChange={onChange} />);
    expect(screen.queryByTestId('calendar')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Pick a day' }));
    expect(screen.getByTestId('calendar')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Month before' }));
    await user.press(screen.getByRole('button', { name: `${lastMonth}-01` }));
    expect(onChange).toHaveBeenLastCalledWith(`${lastMonth}-01`);
    expect(screen.queryByTestId('calendar')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Pick a day' }));
    await user.press(screen.getByRole('button', { name: 'Close calendar' }));
    expect(screen.queryByTestId('calendar')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('segmented tabs, search box, inputs', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    await render(
      <>
        <Segmented options={[{ value: 'a', en: 'A', hi: 'ए', count: 2 }, { value: 'b', en: 'B' }]} value="a" onChange={onChange} />
        <SearchBox value="ok" onChangeText={onChange} placeholder="Find" />
        <Input label="Amount" value="" onChangeText={onChange} prefix="₹" suffix="kg" big multiline />
      </>,
    );
    expect(screen.getByText('A (2)')).toBeOnTheScreen();
    await user.press(screen.getByRole('tab', { name: 'B' }));
    expect(onChange).toHaveBeenLastCalledWith('b');
    await user.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    await user.type(screen.getByLabelText('Amount'), '5');
    expect(onChange).toHaveBeenLastCalledWith('5');
  });
});

describe('cards and actions', () => {
  test('record card: tap, pending, refused, read-only', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const { rerender } = await render(<RecordCard title="Okra" subtitle="4 kg" value="₹240" pending error="Bad" onPress={onPress} />);
    expect(screen.getByLabelText('Waiting to send')).toBeOnTheScreen();
    expect(screen.getByText('Not accepted: Bad')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Okra' }));
    expect(onPress).toHaveBeenCalled();
    await rerender(<RecordCard title="Okra" />);
    expect(screen.getByRole('button', { name: 'Okra' })).toBeDisabled();
  });

  test('save, cancel, delete asks first', async () => {
    const user = userEvent.setup();
    const fns = { onSave: jest.fn(), onCancel: jest.fn(), onDelete: jest.fn() };
    const { rerender } = await render(<EditorActions {...fns} />);
    await user.press(screen.getByRole('button', { name: 'Save' }));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Keep it' }));
    expect(fns.onDelete).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Delete' }));
    await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(fns).toMatchObject({ onSave: expect.any(Function) });
    expect(fns.onSave).toHaveBeenCalled();
    expect(fns.onCancel).toHaveBeenCalled();
    expect(fns.onDelete).toHaveBeenCalled();
    await rerender(<EditorActions onSave={fns.onSave} onCancel={fns.onCancel} saveLabel="Save check" />);
    expect(screen.getByRole('button', { name: 'Save check' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  test('thumbs, add button, hint', async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<Thumbs urls={[]} />);
    expect(screen.queryByLabelText('Photo')).toBeNull();
    await rerender(
      <>
        <Thumbs urls={['https://p/1.jpg']} />
        <AddButton label="New" onPress={onPress} />
        <Hint text={null} />
        <Hint text="Enter the amount" />
      </>,
    );
    expect(screen.getByLabelText('Photo')).toBeOnTheScreen();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the amount');
  });
});

test('a field label without Hindi', async () => {
  await render(<Field en="Note"><Hint text="x" /></Field>);
  expect(screen.getByText('Note')).toBeOnTheScreen();
});

describe('EntryCard / entryLine', () => {
  test('one line: details, who, photos, note; empty parts left out', () => {
    expect(entryLine({ details: ['4 kg', null, false], by: 'Asha', photos: 2, note: 'Tender' })).toBe('4 kg · By Asha · 2 photos · Tender');
    expect(entryLine({ by: 'Asha', photos: 1 })).toBe('By Asha · 1 photo');
    expect(entryLine({ by: null, photos: 0, note: null })).toBeNull();
    expect(entryLine({})).toBeNull();
    // Old imported rows: the API says "Unknown" for nobody recorded.
    expect(entryLine({ details: ['2 kg'], by: 'Unknown' })).toBe('2 kg');
  });

  test('a day or crop is one card of flat rows, with its total beside the heading', async () => {
    const onPress = jest.fn();
    await render(
      <GroupCard title="12 Dec" note="9 kg · 3 harvests" testID="g">
        <EntryCard flat title="Palak" value="2.4 kg" onPress={onPress} />
        <EntryCard flat title="Guava" value="5.1 kg" />
      </GroupCard>,
    );
    expect(screen.getByText('12 Dec')).toBeOnTheScreen();
    expect(screen.getByText('9 kg · 3 harvests')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Palak' }));
    expect(onPress).toHaveBeenCalled();
    await render(<GroupCard title="Chilli">{null}</GroupCard>);
    expect(screen.getByText('Chilli')).toBeOnTheScreen();
  });

  test('renders the line under the title and opens on tap', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    await render(<EntryCard title="Okra · Walk-in" value="₹240" details={['4 kg']} by="Gagan" note="cash" pending error="Bad" onPress={onPress} />);
    expect(screen.getByText('4 kg · By Gagan · cash')).toBeOnTheScreen();
    expect(screen.getByText('Not accepted: Bad')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Okra · Walk-in' }));
    expect(onPress).toHaveBeenCalled();
  });
});
