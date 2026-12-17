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

/** A file someone chose: checked (PDF or photo, at most 15 MB), kept with the waiting photos, its name as the caption. */
export async function toBill(file: { uri: string; name: string; mimeType?: string; size?: number }, now = Date.now()): Promise<BillPick> {
  const type = (file.mimeType ?? '').toLowerCase();
  const ext = BILL_TYPES[type];
  if (!ext) return { problem: 'Choose a PDF or a photo (JPEG, PNG, WebP or HEIC).' };
  if ((file.size ?? 0) > BILL_MAX_BYTES) return { problem: 'That file is over 15 MB. Send a smaller copy.' };
  const uri = await keepPhoto(file.uri, `bill-${now}`, ext);
  return { bill: { uri, mimeType: type, caption: file.name.slice(0, NAME_MAX) } };
}
