import { render, screen, userEvent, within } from '@testing-library/react-native';
import CustomersScreen from '../../src/app/customers';
import SalesScreen, { PAGE } from '../../src/app/sales';
import { todayISO } from '../../src/lib/draft';
import { params, router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import { recordsState } from '../mocks/records';
import { base, customer, sale } from '../lib/records/fixtures';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/records/useRecords', () => require('../mocks/records'));

const today = todayISO();

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = { ...ownerFarm, role: 'supervisor' };
  ownerState.ready = true;
  Object.assign(recordsState, {
    ready: true, can: { sales: true, plantings: true, fixEntries: true, trees: true }, pending: new Set(), errors: new Map(), ops: [],
    data: base({ sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, crop: null, customer: null, quantityKg: null, amountInr: 100, clientId: null })] }),
  });
});

test('waits for the saved sign-in, then needs one', async () => {
  ownerState.ready = false;
  const { rerender } = await render(<SalesScreen />);
  expect(screen.queryByText(/Sales/)).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await rerender(<SalesScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('without Sales access (an Admin): back to the owner home', async () => {
  ownerState.farm = { ...ownerFarm, role: 'office' };
  await render(<SalesScreen />);
  expect(screen.getByText('redirect:/owner')).toBeOnTheScreen();
});

test('each crop in the total card shows its ₹/kg and opens its price by month', async () => {
  const user = userEvent.setup();
  await render(<SalesScreen />);
  // Okra: ₹240 over 4 kg. "Other goods" has no kilograms, so no price and no link.
  expect(within(screen.getByTestId('sales-summary')).getByText('₹60/kg')).toBeOnTheScreen();
  expect(screen.queryByTestId('sales-crop-other')).toBeNull();
  await user.press(screen.getByTestId('sales-crop-1'));
  expect(router.push).toHaveBeenLastCalledWith('/sale-prices?crop=1');
  await user.press(screen.getByText('Prices by month'));
  expect(router.push).toHaveBeenLastCalledWith('/sale-prices');
});

test('refused changes are counted in the bar', async () => {
  recordsState.ops = [{ stuck: true }, {}] as never;
  await render(<SalesScreen />);
  expect(screen.getByTestId('sync-bar')).toHaveTextContent(/1 not accepted|refused|not accepted/i);
  await userEvent.setup().press(screen.getByTestId('sync-bar'));
  expect(recordsState.refresh).toHaveBeenCalled();
  recordsState.ops = [];
});

test('totals for the period, sales by day, back and refresh', async () => {
  const user = userEvent.setup();
  await render(<SalesScreen />);
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Manager');
  expect(screen.getByTestId('sales-total')).toHaveTextContent('₹340');
  expect(screen.getByText('2 sales · 4 kg')).toBeOnTheScreen();
  expect(screen.getByText('Okra · Ravi')).toBeOnTheScreen();
  expect(screen.getByText('Other goods · Walk-in')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'All time' }));
  await user.press(screen.getByRole('button', { name: 'All time' }));
  await user.press(screen.getByTestId('sync-dot'));
  expect(recordsState.refresh).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull(); // a tab: no Back
});

test('"By month": months with sales, newest first, opens on the last finished one', async () => {
  const user = userEvent.setup();
  recordsState.data = base({
    sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: '2020-03-31', amountInr: 100 }), sale({ id: '7', saleDate: '2020-03-01', amountInr: 50 }), sale({ id: '8', saleDate: '2020-02-29', amountInr: 7 })],
  });
  const { rerender } = await render(<SalesScreen />);
  expect(screen.queryByLabelText('Month')).toBeNull();
  await user.press(screen.getByRole('button', { name: 'By month' }));
  expect(within(screen.getByLabelText('Month')).getAllByRole('button')).toHaveLength(3);
  expect(screen.getByRole('button', { name: 'Mar 2020', selected: true })).toBeOnTheScreen();
  expect(screen.getByTestId('sales-total')).toHaveTextContent('₹150');
  await user.press(screen.getByRole('button', { name: 'Feb 2020' }));
  expect(screen.getByTestId('sales-total')).toHaveTextContent('₹7');
  // Its only sale is gone: back to the latest finished month.
  recordsState.data = base({ sales: recordsState.data.sales.slice(0, 3) });
  await rerender(<SalesScreen />);
  expect(screen.getByTestId('sales-total')).toHaveTextContent('₹150');
  recordsState.data = base({ sales: [] });
  await rerender(<SalesScreen />);
  expect(screen.queryByLabelText('Month')).toBeNull();
  expect(screen.getByText(/^No sales yet/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'This year' }));
});

test('opened from "+ Add" on Today: the new-sale form is already open', async () => {
  params.add = '1';
  await render(<SalesScreen />);
  expect(screen.getByText('New sale')).toBeOnTheScreen();
  expect(screen.queryByTestId('add-menu')).toBeNull();
  delete params.add;
});

test('a reload of "?add=1" opens the form once the saved sign-in shows the role may add', async () => {
  params.add = '1';
  recordsState.can = { ...recordsState.can, sales: false };
  const { rerender } = await render(<SalesScreen />);
  expect(screen.queryByText('New sale')).toBeNull();
  recordsState.can = { ...recordsState.can, sales: true };
  await rerender(<SalesScreen />);
  expect(screen.getByText('New sale')).toBeOnTheScreen();
  delete params.add;
});

test("opened from Today's latest sales: that sale is open", async () => {
  params.sale = '5';
  recordsState.data = base({ sales: [sale({ saleDate: today })] });
  await render(<SalesScreen />);
  delete params.sale;
  expect(screen.getByTestId('edit-sheet')).toBeOnTheScreen();
  // Read only first: day, crop, buyer, kg, amount; the pencil opens the form.
  expect(within(screen.getByTestId('record-details')).getByText('Ravi')).toBeOnTheScreen();
  expect(within(screen.getByTestId('record-details')).getByText('4 kg')).toBeOnTheScreen();
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByLabelText('Amount in rupees')).toBeOnTheScreen();
});

test('one sale, pending and refused marks; empty period', async () => {
  recordsState.data = base({ sales: [sale({ saleDate: today, quantityKg: null, notes: 'cash' })] });
  recordsState.pending = new Set(['5']);
  recordsState.errors = new Map([['5', 'Unknown crop']]);
  const { rerender } = await render(<SalesScreen />);
  expect(screen.getByText('1 sale')).toBeOnTheScreen();
  // Same card line as harvests: who added it, then the note.
  expect(screen.getByText('By Gagan · cash')).toBeOnTheScreen();
  expect(screen.getByText('Not accepted: Unknown crop')).toBeOnTheScreen();
  recordsState.data = base({ sales: [] });
  await rerender(<SalesScreen />);
  expect(screen.getByText(/^No sales yet\. Tap “\+ Add”, then Sale/)).toBeOnTheScreen();
  // Sales exist, just none in this period.
  recordsState.data = base({ sales: [sale({ saleDate: '2020-01-02' })] });
  await rerender(<SalesScreen />);
  expect(screen.getByText('No sales in this period.')).toBeOnTheScreen();
  // Someone who can't add sales gets no "Tap + Sale".
  recordsState.can = { ...recordsState.can, sales: false };
  recordsState.data = base({ sales: [] });
  await rerender(<SalesScreen />);
  expect(screen.getByText('No sales yet. They show here as soon as someone records one.')).toBeOnTheScreen();
});

test('add a sale: amount first, a new buyer by name, sent without empty fields', async () => {
  const user = userEvent.setup();
  recordsState.newClientId.mockReturnValueOnce('cust-1').mockReturnValueOnce('sale-1');
  await render(<SalesScreen />);
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-sale'));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText(/Enter the amount/)).toBeOnTheScreen();
  await user.type(screen.getByLabelText('Amount in rupees'), '1250');
  await user.press(screen.getByRole('button', { name: 'Okra' }));
  await user.type(screen.getByLabelText('Find or add a buyer'), 'Sunita');
  await user.press(screen.getByRole('button', { name: '+ Add “Sunita”' }));
  expect(recordsState.change).toHaveBeenCalledWith({ type: 'create', kind: 'customer', clientId: 'cust-1', body: { name: 'Sunita' } });
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({
    type: 'create', kind: 'sale', clientId: 'sale-1', body: { saleDate: today, amountInr: 1250, cropId: '1', customerId: 'local:cust-1' },
  });
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  expect(screen.getByText('Sale added')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'sale', id: 'local:sale-1' });
});

test('"+ New buyer" in place: needs a name, adds and selects it, reuses a same-name buyer, cancel', async () => {
  const user = userEvent.setup();
  recordsState.data = base({ customers: [customer(), customer({ id: '9', name: 'Old Buyer', active: false })] });
  recordsState.newClientId.mockReturnValueOnce('cust-1').mockReturnValueOnce('sale-1');
  await render(<SalesScreen />);
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-sale'));
  await user.type(screen.getByLabelText('Amount in rupees'), '300');
  await user.press(screen.getByRole('link', { name: 'New buyer' }));
  await user.press(screen.getByTestId('add-buyer-inline'));
  expect(screen.getByText('Type the buyer’s name')).toBeOnTheScreen();
  await user.press(within(screen.getByTestId('new-buyer-inline')).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('new-buyer-inline')).toBeNull();
  // A search already typed fills the name.
  await user.type(screen.getByLabelText('Find or add a buyer'), 'Meena');
  await user.press(screen.getByRole('link', { name: 'New buyer' }));
  expect(screen.getByLabelText('New buyer name').props.value).toBe('Meena');
  await user.type(screen.getByLabelText('New buyer name'), '  Devi');
  // Contact and location are optional; a bad contact number is refused.
  await user.type(screen.getByLabelText('New buyer contact'), 'abc');
  await user.press(screen.getByTestId('add-buyer-inline'));
  expect(screen.getByText(/Phone must be digits/)).toBeOnTheScreen();
  expect(recordsState.change).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText('New buyer contact'));
  await user.type(screen.getByLabelText('New buyer contact'), '98765 43210');
  await user.type(screen.getByLabelText('New buyer location'), ' Bundi ');
  await user.press(screen.getByTestId('add-buyer-inline'));
  expect(recordsState.change).toHaveBeenCalledWith({
    type: 'create', kind: 'customer', clientId: 'cust-1', body: { name: 'Meena Devi', phone: '98765 43210', location: 'Bundi' },
  });
  expect(screen.queryByTestId('new-buyer-inline')).toBeNull();
  expect(screen.getByLabelText('Find or add a buyer').props.value).toBe('');
  // Same name as a buyer already on the list (even turned off): that one is picked, no duplicate.
  await user.press(screen.getByRole('link', { name: 'New buyer' }));
  await user.type(screen.getByLabelText('New buyer name'), 'old buyer');
  await user.press(screen.getByTestId('add-buyer-inline'));
  expect(recordsState.change).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Old Buyer', selected: true })).toBeOnTheScreen();
  // The picked buyer's contact and location show under the picker.
  await user.press(screen.getByRole('button', { name: 'Ravi' }));
  expect(screen.getByText('9876500011 · Kota')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'sale', body: expect.objectContaining({ customerId: '7' }) }));
});

test('buyer search finds by name or phone; an exact name offers no add; walk-in clears', async () => {
  const user = userEvent.setup();
  recordsState.data = base({
    sales: [sale({ saleDate: today })],
    customers: [customer(), customer({ id: '8', name: 'Asha', phone: '9000000008' }), customer({ id: '9', name: 'Old', active: false }), customer({ id: '10', name: 'Nophone', phone: null })],
  });
  await render(<SalesScreen />);
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByRole('button', { name: 'Ravi', selected: true })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Old' })).toBeNull();
  await user.type(screen.getByLabelText('Find or add a buyer'), '90000');
  expect(screen.getByRole('button', { name: 'Asha' })).toBeOnTheScreen();
  await user.clear(screen.getByLabelText('Find or add a buyer'));
  await user.type(screen.getByLabelText('Find or add a buyer'), 'asha');
  expect(screen.queryByRole('button', { name: /Add “/ })).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Walk-in' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'sale', id: '5', body: { customerId: null } });
});

test('market sales: picked like a buyer, shown as Market, and switching back to a buyer unmarks it', async () => {
  const user = userEvent.setup();
  recordsState.newClientId.mockReturnValueOnce('sale-m');
  recordsState.data = base({ sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, customer: null, market: true })] });
  await render(<SalesScreen />);
  expect(screen.getByText('Okra · Market')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra · Market' }));
  expect(within(screen.getByTestId('record-details')).getByText('Market')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.getByRole('button', { name: 'Market', selected: true })).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'sale', id: '6', body: { customerId: '7', market: false } });
  // A sale to Ravi moved to the market: the buyer is cleared.
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('button', { name: 'Market' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'sale', id: '5', body: { customerId: null, market: true } });
  // A new market sale.
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-sale'));
  await user.type(screen.getByLabelText('Amount in rupees'), '900');
  await user.press(screen.getByRole('button', { name: 'Market' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'create', kind: 'sale', clientId: 'sale-m', body: { saleDate: today, amountInr: 900, market: true } });
});

test('edit in place sends only what changed; nothing changed sends nothing; delete', async () => {
  const user = userEvent.setup();
  await render(<SalesScreen />);
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
  // The buyer's contact and location come from the customer list.
  expect(within(screen.getByTestId('record-details')).getByText('9876500011')).toBeOnTheScreen();
  expect(within(screen.getByTestId('record-details')).getByText('Kota')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).not.toHaveBeenCalled();
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  // Cancel goes back to the read-only view.
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByTestId('record-details')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.clear(screen.getByLabelText('Amount in rupees'));
  await user.type(screen.getByLabelText('Amount in rupees'), '300');
  await user.type(screen.getByLabelText('Note'), 'UPI');
  await user.type(screen.getByLabelText('Kilograms sold'), '0');
  await user.press(screen.getByRole('button', { name: 'Day before' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'sale', id: '5', body: { saleDate: expect.any(String), amountInr: 300, quantityKg: 40, notes: 'UPI' } });
  // The form slides up in a sheet; Undo puts the old values back.
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'sale', id: '5', body: { saleDate: expect.any(String), amountInr: 240, quantityKg: 4, notes: null } });
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  expect(screen.getByTestId('edit-sheet')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  await user.press(screen.getByRole('button', { name: 'Edit' }));
  await user.press(screen.getByRole('button', { name: 'Delete' }));
  await user.press(screen.getByRole('button', { name: 'Yes, delete' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'delete', kind: 'sale', id: '5' });
  await user.press(screen.getByRole('button', { name: 'Undo' }));
  expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'create', kind: 'sale', clientId: 'cid-1', body: expect.objectContaining({ amountInr: 240 }) });
  await user.press(screen.getByTestId('add-menu'));
  await user.press(screen.getByTestId('add-sale'));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByTestId('add-menu')).toBeOnTheScreen();
});

test('long lists page with "Show more"', async () => {
  const user = userEvent.setup();
  recordsState.data = base({ sales: Array.from({ length: PAGE + 5 }, (_, i) => sale({ id: String(100 + i), saleDate: today, notes: `n${i}` })) });
  await render(<SalesScreen />);
  expect(screen.queryByText(new RegExp(`n${PAGE + 1}$`))).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Show more (5)' }));
  expect(screen.getByText(new RegExp(`n${PAGE + 1}$`))).toBeOnTheScreen();
  screen.getByTestId('records-scroll').props.refreshControl.props.onRefresh();
  expect(recordsState.refresh).toHaveBeenCalled();
});

test('read only for admins: totals and who added, no editing', async () => {
  const user = userEvent.setup();
  recordsState.can = { sales: false, plantings: false, fixEntries: false, trees: false, expenses: false };
  ownerState.farm = ownerFarm;
  await render(<SalesScreen />);
  expect(screen.queryByTestId('mode-badge')).toBeNull(); // an Owner has no role chip
  expect(screen.getByText(/Adding sales needs Write on Sales/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Okra · Ravi' }));
  expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(screen.queryByLabelText('Amount in rupees')).toBeNull();
  // A walk-in sale of other goods with no kilograms.
  await user.press(screen.getByRole('button', { name: 'Close form' }));
  await user.press(screen.getByRole('button', { name: 'Other goods · Walk-in' }));
  expect(within(screen.getByTestId('record-details')).getByText('Walk-in')).toBeOnTheScreen();
  expect(within(screen.getByTestId('record-details')).queryByText('Quantity')).toBeNull();
  await render(<CustomersScreen />);
  expect(screen.queryByTestId('new-customer')).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Ravi' }));
  expect(screen.getByText(/Added by Gagan/)).toBeOnTheScreen();
});

describe('customers tab', () => {
  test('lists buyers with their sales; add, edit, turn off', async () => {
    const user = userEvent.setup();
    recordsState.data = base({
      sales: [sale({ saleDate: today }), sale({ id: '6', saleDate: today, customer: { id: '20', name: 'Big' } }), sale({ id: '7', saleDate: today, customer: { id: '20', name: 'Big' } })],
      customers: [customer(), customer({ id: '8', name: 'Asha', phone: null, location: null, active: false }), customer({ id: '20', name: 'Big', phone: null, location: null })],
    });
    await render(<CustomersScreen />);
    expect(screen.getByText('2 active')).toBeOnTheScreen();
    expect(screen.queryByTestId('sales-summary')).toBeNull();
    expect(screen.getByText('9876500011 · Kota · 1 sale')).toBeOnTheScreen();
    expect(screen.getByText('Asha (off)')).toBeOnTheScreen();
    expect(screen.getByText('No sales yet')).toBeOnTheScreen();
    expect(screen.getByText('2 sales')).toBeOnTheScreen();

    await user.press(screen.getByTestId('new-customer'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(/Enter a name/)).toBeOnTheScreen();
    await user.type(screen.getByLabelText('Customer name'), 'Meena');
    await user.type(screen.getByLabelText('Location'), 'Bundi');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'create', kind: 'customer', clientId: 'cid-1', body: { name: 'Meena', location: 'Bundi' } });

    await user.press(screen.getByRole('button', { name: 'Ravi' }));
    expect(screen.getByText('1 · ₹240')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Turned off' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'customer', id: '7', body: { active: false } });
    await user.press(screen.getByRole('button', { name: 'Active' }));
    expect(recordsState.change).toHaveBeenCalledTimes(2);
    await user.clear(screen.getByLabelText('Contact number'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'customer', id: '7', body: { phone: null } });
    expect(screen.getByText('Customer saved')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'customer', id: '7', body: { phone: '9876500011' } });
    await user.press(screen.getByRole('button', { name: 'Ravi' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(recordsState.change).toHaveBeenCalledTimes(4);
    await user.press(screen.getByRole('button', { name: 'Asha (off)' }));
    expect(screen.getByText('None yet')).toBeOnTheScreen();
    expect(screen.getByText('Turned off')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    await user.press(screen.getByRole('button', { name: 'Active' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'customer', id: '8', body: { active: true } });
    await user.press(screen.getByRole('button', { name: 'Undo' }));
    expect(recordsState.change).toHaveBeenLastCalledWith({ type: 'update', kind: 'customer', id: '8', body: { active: false } });
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Customer name')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Close form' }));
    await user.press(screen.getByTestId('new-customer'));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    // Back goes to More (Farm setup).
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/more');
    router.canGoBack.mockReturnValueOnce(true);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
  });

  test('no customers yet', async () => {
    const user = userEvent.setup();
    recordsState.data = base({ customers: [] });
    const { unmount } = await render(<CustomersScreen />);
    expect(screen.getByText('No buyers yet. Tap “+ Buyer”, or add a buyer from the sale form.')).toBeOnTheScreen();
    await unmount();
    recordsState.can = { ...recordsState.can, sales: false };
    await render(<CustomersScreen />);
    expect(screen.getByText('No buyers yet.')).toBeOnTheScreen();
  });
});
