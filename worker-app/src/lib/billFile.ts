import type { BillPick } from './billPick';

/**
 * "Upload PDF or file" on an expense (Gagan, Dec 2026: invoices often come
 * as PDFs by email or WhatsApp) is in the web app only for now
 * (billFile.web.ts). Phones would need expo-document-picker, a native
 * module: it changes the app's fingerprint, so no update reaches the
 * installed apps until a new store build (Dec 17 2026: Expo's free builds
 * for the month were used up, and every change since stayed off phones).
 * Put it back together with the next store build.
 */
export const CAN_PICK_BILL_FILE = false;

/** Phones have no file picker yet: nothing is chosen. */
export async function pickBillFile(): Promise<BillPick> {
  return null;
}
