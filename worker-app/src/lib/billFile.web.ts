import { BILL_TYPES, type BillPick, toBill } from './billPick';

/** The web app opens the browser's file chooser (computer or phone browser). */
export const CAN_PICK_BILL_FILE = true;

/** One PDF or photo up to 15 MB, kept with the waiting photos, its name as the caption. null when cancelled. */
export function pickBillFile(now = Date.now()): Promise<BillPick> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = Object.keys(BILL_TYPES).join(',');
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve(toBill({ uri: URL.createObjectURL(file), name: file.name, mimeType: file.type, size: file.size }, now));
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
