import * as DocumentPicker from 'expo-document-picker';
import type { PendingPhoto } from './outbox';
import { keepPhoto } from './photoFiles';

/** What an expense's bill may be: a PDF invoice or a photo (the API's EXPENSE_FILE_TYPES). */
export const BILL_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

/** The bucket's limit per file. */
export const BILL_MAX_BYTES = 15 * 1024 * 1024;

/** The longest file name kept as the bill's caption (the API takes 200). */
const NAME_MAX = 120;

export type BillPick = { bill: PendingPhoto } | { problem: string } | null;

/**
 * "Upload PDF or file" on an expense (Gagan, Dec 2026: invoices often come
 * as PDFs by email or WhatsApp): the phone's file picker (the browser's in
 * the web app), one PDF or photo up to 15 MB. The file is kept with the
 * waiting photos (lib/photoFiles) so it survives until it is sent, and its
 * name rides along as the caption. null when cancelled.
 */
export async function pickBillFile(now = Date.now()): Promise<BillPick> {
  const res = await DocumentPicker.getDocumentAsync({ type: Object.keys(BILL_TYPES), copyToCacheDirectory: true, base64: false });
  const file = res.canceled ? undefined : res.assets?.[0];
  if (!file) return null;
  const type = (file.mimeType ?? '').toLowerCase();
  const ext = BILL_TYPES[type];
  if (!ext) return { problem: 'Choose a PDF or a photo (JPEG, PNG, WebP or HEIC).' };
  if ((file.size ?? 0) > BILL_MAX_BYTES) return { problem: 'That file is over 15 MB. Send a smaller copy.' };
  const uri = await keepPhoto(file.uri, `bill-${now}`, ext);
  return { bill: { uri, mimeType: type, caption: file.name.slice(0, NAME_MAX) } };
}
