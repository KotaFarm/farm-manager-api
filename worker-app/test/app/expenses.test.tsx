import { render, screen, userEvent, within } from '@testing-library/react-native';
import { Linking } from 'react-native';
import ExpensesScreen, { PAGE, invoiceLabel } from '../../src/app/expenses';
import SalesScreen from '../../src/app/sales';
import { pickPhoto } from '../../src/lib/device';
import { todayISO } from '../../src/lib/draft';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base, expense } from '../lib/records/fixtures';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));
jest.mock('../../src/lib/device', () => {
  const g = jest.fn();
  return { newClientId: () => 'c', pickPhoto: jest.fn(), pickFromGallery: g, pickMedia: jest.fn(async () => ({ picked: (await g()) ?? [], skipped: 0 })), recordVideo: jest.fn(async () => ({ picked: [], skipped: 0 })) };
});
const mockPick = pickPhoto as jest.Mock;
const mockPickBill = jest.fn();
jest.mock('../../src/lib/billFile', () => ({ CAN_PICK_BILL_FILE: true, pickBillFile: (...a: unknown[]) => mockPickBill(...a) }));
jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
const mockSaveCsv = jest.fn();
jest.mock('../../src/lib/download', () => ({ saveCsv: (...a: unknown[]) => mockSaveCsv(...a) }));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { expensesCsv: jest.fn(async () => 'Date\r\n') } }));
import { api } from '../../src/lib/api';

const today = todayISO();

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = { ...ownerFarm, role: 'supervisor' };
  ownerState.ready = true;
  for (const k of Object.keys(params)) delete params[k];
  Object.assign(recordsState, {
    ready: true, can: { sales: true, plantings: true, fixEntries: true, trees: true, expenses: true }, pending: new Set(), errors: new Map(), ops: [],
    data: base({
      expenses: [
        expense({ spentOn: today }),
        expense({ id: '22', spentOn: today, amountInr: 500, category: 'labour', paid: false, notes: null, clientId: null }),
      ],
    }),
  });
});

test('waits for the saved sign-in, then needs one', async () => {
  ownerState.ready = false;
  const { rerender } = await render(<ExpensesScreen />);
  expect(screen.queryByText('Expenses')).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await rerender(<ExpensesScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('only Owners and Managers: a Viewer goes back to Today and sees no Expenses switch on Sales', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer' };
  await render(<ExpensesScreen />);
  expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
  await render(<SalesScreen />);
  expect(screen.queryByRole('tab', { name: 'Expenses' })).toBeNull();
});

test('Sales | Expenses switch both ways', async () => {
  const user = userEvent.setup();
  await render(<SalesScreen />);
  await user.press(screen.getByRole('tab', { name: 'Expenses' }));
  expect(router.replace).toHaveBeenCalledWith('/expenses');
  await render(<ExpensesScreen />);
  await user.press(screen.getAllByRole('tab', { name: 'Sales' }).at(-1)!);
  expect(router.replace).toHaveBeenCalledWith('/sales');
});

test('totals, still to pay, by category; rows by day; refresh; refused count', async () => {
  const user = userEvent.setup();
  recordsState.ops = [{ stuck: true }] as never;
  await render(<ExpensesScreen />);
  expect(screen.getByTestId('expenses-total')).toHaveTextContent('₹2,000');
  expect(screen.getByText('2 expenses · ₹500 still to pay')).toBeOnTheScreen();
  expect(screen.getByText('⛽ Fuel')).toBeOnTheScreen();
  expect(screen.getByText('👷 Labour · to pay')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'All time' }));
  screen.getByTestId('records-scroll').props.refreshControl.props.onRefresh();
  await user.press(screen.getByTestId('sync-dot'));
  await user.press(screen.getByTestId('sync-bar'));
  expect(recordsState.refresh).toHaveBeenCalledTimes(3);
  recordsState.ops = [];
});

test('empty: says how to add one; none in the period', async () => {
  recordsState.data = base({ expenses: [] });
  const { rerender } = await render(<ExpensesScreen />);
  expect(screen.getByText(/No expenses yet/)).toBeOnTheScreen();
  expect(screen.getByText('1 expense'.replace('1', '0') + 's')).toBeOnTheScreen();
  recordsState.data = base({ expenses: [expense({ spentOn: '2020-01-01T00:00:00.000Z' })] });
  await rerender(<ExpensesScreen />);
  expect(screen.getByText('No expenses in this period.')).toBeOnTheScreen();
  expect(screen.getByText('0 expenses')).toBeOnTheScreen();
});

test('one expense says "1 expense"; show more pages', async () => {
  const user = userEvent.setup();
  recordsState.data = base({ expenses: Array.from({ length: PAGE + 1 }, (_, i) => expense({ id: String(100 + i), spentOn: today })) });
  await render(<ExpensesScreen />);
  await user.press(screen.getByRole('button', { name: 'Show more (1)' }));
  expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  recordsState.data = base({ expenses: [expense({ spentOn: today })] });
  await render(<ExpensesScreen />);
  expect(screen.getByText('1 expense')).toBeOnTheScreen();
});

test('add: the bill photo, amount and category are what it needs; Undo deletes it', async () => {
  const user = userEvent.setup();
  await render(<ExpensesScreen />);
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-expense'));
  const sheet = within(screen.getByTestId('edit-sheet'));
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(screen.getByText(/Enter the amount/)).toBeOnTheScreen();
  await user.type(sheet.getByLabelText('Amount in rupees'), '250');
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(screen.getByText(/Pick what it was for/)).toBeOnTheScreen();
  await user.press(sheet.getByRole('button', { name: 'Tools' }));
  await user.type(sheet.getByLabelText('Note'), ' Sickle ');
  await user.press(sheet.getByRole('tab', { name: 'To pay' }));
  await user.press(sheet.getByRole('button', { name: 'Day before' }));
  await user.press(sheet.getByRole('button', { name: 'Today' }));
  mockPick.mockResolvedValueOnce({ uri: 'file://bill.jpg', mimeType: 'image/jpeg' });
  await user.press(sheet.getByRole('button', { name: 'Add bill or invoice' }));
  await user.press(screen.getByTestId('bill-camera'));
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({
    type: 'create', kind: 'expense', clientId: 'cid-1',
    body: { spentOn: today, amountInr: 250, category: 'tools', notes: 'Sickle' },
    photos: [{ uri: 'file://bill.jpg', mimeType: 'image/jpeg' }],
  });
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'expense', id: 'local:cid-1' });
});

test('add without a photo; Undo after it was sent deletes the server row', async () => {
  const user = userEvent.setup();
  await render(<ExpensesScreen />);
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-expense'));
  const sheet = within(screen.getByTestId('edit-sheet'));
  await user.type(sheet.getByLabelText('Amount in rupees'), '90');
  await user.press(sheet.getByRole('button', { name: 'Fuel' }));
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'create', kind: 'expense', clientId: 'cid-1', body: { spentOn: today, amountInr: 90, category: 'fuel', paid: true } });
  recordsState.data = base({ expenses: [expense({ id: '77', clientId: 'cid-1' })] });
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'expense', id: '77' });
});

test('"?add=1" opens the form; cancel closes it', async () => {
  params.add = '1';
  await render(<ExpensesScreen />);
  expect(screen.getByText('Add expense')).toBeOnTheScreen();
  expect(screen.queryByTestId('add-menu')).toBeNull();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText('Add expense')).toBeNull();
  await userEvent.setup().press(screen.getByText('⛽ Fuel'));
  await userEvent.setup().press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByTestId('record-details')).toBeNull();
});

test('downloads every expense as a spreadsheet, and says why when it cannot', async () => {
  const user = userEvent.setup();
  await render(<ExpensesScreen />);
  await user.press(screen.getByText('Download all (spreadsheet)'));
  expect(api.expensesCsv).toHaveBeenCalledWith('gtok', ownerFarm.id);
  expect(mockSaveCsv).toHaveBeenCalledWith(`expenses-${today}.csv`, 'Date\r\n');
  mockSaveCsv.mockRejectedValueOnce(new Error('No internet connection'));
  await user.press(screen.getByText('Download all (spreadsheet)'));
  expect(await screen.findByText('No internet connection')).toBeOnTheScreen();
  mockSaveCsv.mockRejectedValueOnce('nope');
  await user.press(screen.getByText('Download all (spreadsheet)'));
  expect(await screen.findByText('Something went wrong')).toBeOnTheScreen();
});

test('"?expense=<id>" from a notification opens that expense', async () => {
  params.expense = '22';
  await render(<ExpensesScreen />);
  const sheet = within(screen.getByTestId('edit-sheet'));
  expect(sheet.getByText('Still to pay')).toBeOnTheScreen();
});

test('a reload of "?add=1" opens the form once the saved sign-in is read', async () => {
  params.add = '1';
  ownerState.farm = null;
  ownerState.ready = false;
  const { rerender } = await render(<ExpensesScreen />);
  ownerState.farm = { ...ownerFarm, role: 'supervisor' };
  ownerState.ready = true;
  await rerender(<ExpensesScreen />);
  expect(screen.getByText('Add expense')).toBeOnTheScreen();
});

test('PDF invoices: picked as a file, saved with the expense, shown as cards that open, counted on the row', async () => {
  const user = userEvent.setup();
  mockPickBill.mockResolvedValueOnce({ bill: { uri: 'file://docs/bill-1.pdf', mimeType: 'application/pdf', caption: 'Invoice 1142.pdf' } });
  await render(<ExpensesScreen />);
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-expense'));
  const sheet = within(screen.getByTestId('edit-sheet'));
  await user.type(sheet.getByLabelText('Amount in rupees'), '18500');
  await user.press(sheet.getByRole('button', { name: 'Seeds/plants' }));
  await user.press(sheet.getByRole('button', { name: 'Add bill or invoice' }));
  await user.press(screen.getByTestId('bill-file'));
  expect(sheet.getByText('Invoice 1142.pdf')).toBeOnTheScreen();
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith(expect.objectContaining({
    type: 'create', photos: [{ uri: 'file://docs/bill-1.pdf', mimeType: 'application/pdf', caption: 'Invoice 1142.pdf' }],
  }));

  const pdf = { url: 'https://api/v1/photos?p=f1%2Fexpenses%2F2026-12%2Fa.pdf&e=1&s=x', caption: 'Invoice 1142.pdf', pdf: true };
  recordsState.data = base({ expenses: [expense({ spentOn: today, photos: [pdf, { url: 'https://api/v1/photos?p=f1%2Fexpenses%2Fb.pdf', caption: null }, { url: 'https://api/p.jpg', caption: null }] })] });
  await render(<ExpensesScreen />);
  expect(screen.getByText(/2 PDF invoices/)).toBeOnTheScreen();
  expect(screen.getByText(/1 photo/)).toBeOnTheScreen();
  await user.press(screen.getByText('⛽ Fuel'));
  const open = within(screen.getByTestId('edit-sheet'));
  expect(open.getByText('Invoice 1142.pdf')).toBeOnTheScreen();
  expect(open.getByText('Invoice 2 (PDF)')).toBeOnTheScreen();
  await user.press(open.getByRole('link', { name: 'Open Invoice 1142.pdf' }));
  expect(Linking.openURL).toHaveBeenCalledWith(pdf.url);
  await user.press(open.getByRole('button', { name: 'Edit' }));
  expect(screen.getByRole('button', { name: 'Add another bill or invoice' })).toBeOnTheScreen();
  expect(invoiceLabel(1)).toBe('PDF invoice');
});

test('open read only (bill, sheet row), edit only what changed, add a bill, delete with Undo', async () => {
  const user = userEvent.setup();
  recordsState.data = base({
    expenses: [expense({ spentOn: today, category: 'land', paid: false, fromSheet: true, photos: [{ url: 'https://drive.google.com/file/d/x/view', source: 'GOOGLE_DRIVE', caption: null }] })],
  });
  await render(<ExpensesScreen />);
  await user.press(screen.getByText('📜 Land · to pay'));
  const sheet = within(screen.getByTestId('edit-sheet'));
  expect(sheet.getByText('Still to pay')).toBeOnTheScreen();
  expect(sheet.getByText('Expense sheet (before Dec 17 2026)')).toBeOnTheScreen();
  expect(sheet.getByRole('button', { name: 'Open photo 1 in Google Drive' })).toBeOnTheScreen();
  // Nothing changed: nothing sent.
  await user.press(sheet.getByRole('button', { name: 'Edit' }));
  expect(sheet.getByRole('button', { name: 'Land' })).toBeOnTheScreen(); // the sheet's own category is a tile too
  await user.press(sheet.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).not.toHaveBeenCalled();
  await user.press(screen.getByText('📜 Land · to pay'));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('tab', { name: 'Paid' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'expense', id: '21', body: { paid: true } });
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'expense', id: '21', body: { paid: false } });
  // A bill photo alone is a change.
  await user.press(screen.getByText('📜 Land · to pay'));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  mockPick.mockResolvedValueOnce({ uri: 'file://late.jpg', mimeType: 'image/jpeg' });
  await user.press(screen.getByRole('button', { name: 'Add another bill or invoice' }));
  await user.press(screen.getByTestId('bill-camera'));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'expense', id: '21', body: {}, photos: [{ uri: 'file://late.jpg', mimeType: 'image/jpeg' }] });
  // Delete, then Undo adds it again.
  await user.press(screen.getByText('📜 Land · to pay'));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('button', { name: 'Delete' }));
  await user.press(screen.getByRole('button', { name: /Yes, delete|Delete/ }));
  expect(recordsState.change).toHaveBeenCalledWith({ type: 'delete', kind: 'expense', id: '21' });
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({
    type: 'create', kind: 'expense', clientId: 'cid-1', body: { spentOn: today, amountInr: 1500, category: 'land', notes: 'Diesel for the pump' },
  });
});
