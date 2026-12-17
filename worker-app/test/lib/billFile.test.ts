import { CAN_PICK_BILL_FILE, pickBillFile } from '../../src/lib/billFile';

test('phones have no file picker until the next store build', async () => {
  expect(CAN_PICK_BILL_FILE).toBe(false);
  expect(await pickBillFile()).toBeNull();
});
