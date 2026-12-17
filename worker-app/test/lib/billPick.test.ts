import { BILL_MAX_BYTES, toBill } from '../../src/lib/billPick';
import { keepPhoto } from '../../src/lib/photoFiles';

jest.mock('../../src/lib/photoFiles', () => ({ keepPhoto: jest.fn(async (_uri: string, name: string, ext: string) => `file:///docs/${name}.${ext}`) }));
const file = (a: object) => ({ name: 'Invoice 1142.pdf', uri: 'blob:x', mimeType: 'application/pdf', size: 1000, ...a });

beforeEach(() => jest.clearAllMocks());

test('a PDF is kept with the waiting photos, its file name as the caption', async () => {
  expect(await toBill(file({}), 7)).toEqual({ bill: { uri: 'file:///docs/bill-7.pdf', mimeType: 'application/pdf', caption: 'Invoice 1142.pdf' } });
  expect(keepPhoto).toHaveBeenCalledWith('blob:x', 'bill-7', 'pdf');
});

test('a photo file works too; a long name is cut', async () => {
  const got = await toBill(file({ mimeType: 'IMAGE/PNG', name: `${'a'.repeat(200)}.png`, size: undefined }));
  expect(got).toMatchObject({ bill: { mimeType: 'image/png' } });
  expect((got as { bill: { caption: string } }).bill.caption).toHaveLength(120);
});

test('other types and big files say why', async () => {
  expect(await toBill(file({ mimeType: 'text/html' }))).toEqual({ problem: expect.stringContaining('PDF or a photo') });
  expect(await toBill(file({ mimeType: undefined }))).toEqual({ problem: expect.stringContaining('PDF or a photo') });
  expect(await toBill(file({ size: BILL_MAX_BYTES + 1 }))).toEqual({ problem: expect.stringContaining('15 MB') });
  expect(keepPhoto).not.toHaveBeenCalled();
});
