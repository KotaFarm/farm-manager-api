import { CAN_PICK_BILL_FILE, pickBillFile } from '../../src/lib/billFile.web';
import { toBill } from '../../src/lib/billPick';

jest.mock('../../src/lib/billPick', () => ({
  BILL_TYPES: { 'application/pdf': 'pdf', 'image/jpeg': 'jpg' },
  toBill: jest.fn(async () => ({ bill: { uri: 'idb:bill-3.pdf', mimeType: 'application/pdf', caption: 'a.pdf' } })),
}));

type Listener = () => void;
let input: { type: string; accept: string; files: unknown[] | null; on: Record<string, Listener>; addEventListener: (e: string, f: Listener) => void; click: jest.Mock };
(globalThis as unknown as { document: unknown }).document = {
  createElement: () => {
    input = { type: '', accept: '', files: null, on: {}, addEventListener: (e, f) => (input.on[e] = f), click: jest.fn() };
    return input;
  },
};
(URL as unknown as { createObjectURL: unknown }).createObjectURL = jest.fn(() => 'blob:file');

test('the web app opens the browser file chooser for a PDF or photo', async () => {
  expect(CAN_PICK_BILL_FILE).toBe(true);
  const got = pickBillFile(3);
  expect(input.type).toBe('file');
  expect(input.accept).toBe('application/pdf,image/jpeg');
  expect(input.click).toHaveBeenCalled();
  input.files = [{ name: 'a.pdf', type: 'application/pdf', size: 10 }];
  input.on.change();
  expect(await got).toEqual({ bill: expect.objectContaining({ uri: 'idb:bill-3.pdf' }) });
  expect(toBill).toHaveBeenCalledWith({ uri: 'blob:file', name: 'a.pdf', mimeType: 'application/pdf', size: 10 }, 3);
});

test('nothing chosen or cancelled is null', async () => {
  const a = pickBillFile();
  input.files = [];
  input.on.change();
  expect(await a).toBeNull();
  const b = pickBillFile();
  input.on.cancel();
  expect(await b).toBeNull();
});
