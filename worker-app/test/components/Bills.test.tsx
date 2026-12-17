import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { BillAdd, SavedInvoices, billName, isBillPdf } from '../../src/components/Bills';
import { SHEET_GONE_MAX_MS } from '../../src/components/PhotoAdd';
import { pickBillFile } from '../../src/lib/billFile';
import { pickFromGallery, pickPhoto } from '../../src/lib/device';
import { forgetPhotos } from '../../src/lib/outbox';
import { modalDismiss } from '../mocks/modal';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/outbox', () => ({ forgetPhotos: jest.fn() }));
const mockFiles = { can: true };
jest.mock('../../src/lib/billFile', () => ({
  get CAN_PICK_BILL_FILE() {
    return mockFiles.can;
  },
  pickBillFile: jest.fn(),
}));
jest.mock('../../src/lib/device', () => ({ pickPhoto: jest.fn(), pickFromGallery: jest.fn() }));

const photo = { uri: 'file:///p1.jpg', mimeType: 'image/jpeg' };
const pdf = { uri: 'file:///bill-1.pdf', mimeType: 'application/pdf', caption: 'Invoice 7.pdf' };

afterEach(() => {
  modalDismiss.auto = true;
  Platform.OS = 'ios';
  jest.useRealTimers();
  jest.clearAllMocks();
});

test('tells a PDF by the API flag, else by its address; names one without a file name', () => {
  expect(isBillPdf({ url: 'x.jpg', pdf: true })).toBe(true);
  expect(isBillPdf({ url: 'https://a/v1/photos?p=f%2Fa.pdf&e=1', pdf: undefined })).toBe(true);
  expect(isBillPdf({ url: 'idb:bill-1.pdf' })).toBe(true);
  expect(isBillPdf({ url: 'https://a/x.pdf', pdf: false })).toBe(false);
  expect(billName({ caption: null }, 0, 1)).toBe('Invoice (PDF)');
  expect(billName({ caption: 'a.pdf' }, 0, 1)).toBe('a.pdf');
});

test('saved invoices: nothing without a PDF', async () => {
  await render(<SavedInvoices bills={[{ url: 'https://a/p.jpg' }]} />);
  expect(screen.queryByTestId('saved-invoices')).toBeNull();
});

test('waiting bills show as rows; ✕ drops one and forgets the phone copy', async () => {
  const onChange = jest.fn();
  const user = userEvent.setup();
  const two = { ...photo, uri: 'file:///p2.jpg' };
  await render(<BillAdd bills={[photo, two, pdf, { ...pdf, uri: 'file:///b2.pdf', caption: undefined }]} onChange={onChange} />);
  expect(screen.getByText('Photo of bill 1')).toBeOnTheScreen();
  expect(screen.getByText('Photo of bill 2')).toBeOnTheScreen();
  expect(screen.getByText('Invoice 7.pdf')).toBeOnTheScreen();
  expect(screen.getByText('Invoice (PDF)')).toBeOnTheScreen();
  expect(screen.getAllByText('PDF · sends when you save')).toHaveLength(2);
  await user.press(screen.getByRole('button', { name: 'Remove Invoice 7.pdf' }));
  expect(onChange).toHaveBeenCalledWith([photo, two, { ...pdf, uri: 'file:///b2.pdf', caption: undefined }]);
  expect(forgetPhotos).toHaveBeenCalledWith([pdf]);
});

test('one photo is just "Photo of bill"', async () => {
  await render(<BillAdd bills={[photo]} onChange={jest.fn()} />);
  expect(screen.getByText('Photo of bill')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Add another bill or invoice' })).toBeOnTheScreen();
});

test('iPhone: a picker opens only once the sheet has gone; gallery adds photos', async () => {
  let openWhilePicking: boolean | null = null;
  (pickFromGallery as jest.Mock).mockImplementation(async () => {
    openWhilePicking = screen.queryByTestId('bill-sheet') !== null;
    return [photo];
  });
  const onChange = jest.fn();
  const user = userEvent.setup();
  await render(<BillAdd bills={[]} onChange={onChange} />);
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByTestId('bill-gallery'));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith([photo]));
  expect(openWhilePicking).toBe(false);
});

test("iPhone: if the sheet never says it's gone, the file picker opens anyway; a refused file says why", async () => {
  modalDismiss.auto = false;
  jest.useFakeTimers();
  (pickBillFile as jest.Mock).mockResolvedValue({ problem: 'That file is over 15 MB. Send a smaller copy.' });
  const onChange = jest.fn();
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  await render(<BillAdd bills={[]} onChange={onChange} />);
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByTestId('bill-file'));
  expect(pickBillFile).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(SHEET_GONE_MAX_MS);
  });
  await waitFor(() => expect(screen.getByTestId('bill-problem')).toHaveTextContent(/over 15 MB/));
  expect(onChange).not.toHaveBeenCalled();
});

test('Android and web open pickers straight away; a cancelled pick adds nothing; Cancel and the shade close', async () => {
  Platform.OS = 'android';
  (pickBillFile as jest.Mock).mockResolvedValueOnce(null).mockResolvedValueOnce({ bill: pdf });
  (pickPhoto as jest.Mock).mockResolvedValueOnce(null);
  const onChange = jest.fn();
  const user = userEvent.setup();
  await render(<BillAdd bills={[]} onChange={onChange} hasSaved />);
  expect(screen.getByRole('button', { name: 'Add another bill or invoice' })).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByTestId('bill-file'));
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByTestId('bill-camera'));
  expect(onChange).not.toHaveBeenCalled();
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('bill-sheet')).toBeNull();
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByRole('button', { name: 'Close' }));
  await user.press(screen.getByTestId('add-bill'));
  await user.press(screen.getByTestId('bill-file'));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith([pdf]));
});

test('phones without a file picker say PDFs go through the web app', async () => {
  mockFiles.can = false;
  const user = userEvent.setup();
  await render(<BillAdd bills={[]} onChange={jest.fn()} />);
  await user.press(screen.getByTestId('add-bill'));
  expect(screen.queryByTestId('bill-file')).toBeNull();
  expect(screen.getByTestId('bill-pdf-note')).toHaveTextContent(/web app/);
  mockFiles.can = true;
});
