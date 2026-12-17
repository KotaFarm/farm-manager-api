import * as DocumentPicker from 'expo-document-picker';
import { BILL_MAX_BYTES, pickBillFile } from '../../src/lib/billFile';
import { keepPhoto } from '../../src/lib/photoFiles';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('../../src/lib/photoFiles', () => ({ keepPhoto: jest.fn(async (_uri: string, name: string, ext: string) => `file:///docs/${name}.${ext}`) }));
const pick = DocumentPicker.getDocumentAsync as jest.Mock;
const asset = (a: object) => ({ canceled: false, assets: [{ name: 'Invoice 1142.pdf', uri: 'file:///cache/x.pdf', mimeType: 'application/pdf', size: 1000, lastModified: 0, ...a }] });

beforeEach(() => jest.clearAllMocks());

test('a PDF is kept with the waiting photos, its file name as the caption', async () => {
  pick.mockResolvedValue(asset({}));
  expect(await pickBillFile(7)).toEqual({ bill: { uri: 'file:///docs/bill-7.pdf', mimeType: 'application/pdf', caption: 'Invoice 1142.pdf' } });
  expect(pick).toHaveBeenCalledWith(expect.objectContaining({ type: expect.arrayContaining(['application/pdf', 'image/jpeg']), copyToCacheDirectory: true, base64: false }));
  expect(keepPhoto).toHaveBeenCalledWith('file:///cache/x.pdf', 'bill-7', 'pdf');
});

test('a photo file works too; a long name is cut', async () => {
  pick.mockResolvedValue(asset({ mimeType: 'IMAGE/PNG', name: `${'a'.repeat(200)}.png`, size: undefined }));
  const got = await pickBillFile(1);
  expect(got).toMatchObject({ bill: { mimeType: 'image/png' } });
  expect((got as { bill: { caption: string } }).bill.caption).toHaveLength(120);
});

test('cancelled is null; other types and big files say why', async () => {
  pick.mockResolvedValueOnce({ canceled: true, assets: null });
  expect(await pickBillFile()).toBeNull();
  pick.mockResolvedValueOnce({ canceled: false, assets: [] });
  expect(await pickBillFile()).toBeNull();
  pick.mockResolvedValueOnce(asset({ mimeType: 'text/html' }));
  expect(await pickBillFile()).toEqual({ problem: expect.stringContaining('PDF or a photo') });
  pick.mockResolvedValueOnce(asset({ mimeType: undefined }));
  expect(await pickBillFile()).toEqual({ problem: expect.stringContaining('PDF or a photo') });
  pick.mockResolvedValueOnce(asset({ size: BILL_MAX_BYTES + 1 }));
  expect(await pickBillFile()).toEqual({ problem: expect.stringContaining('15 MB') });
  expect(keepPhoto).not.toHaveBeenCalled();
});
