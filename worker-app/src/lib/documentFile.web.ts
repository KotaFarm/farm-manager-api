import type { PickedFile } from './useFarmDocuments';

/** Ways to add a document's file in the web app: any PDF or photo on the computer or phone. */
export const DOCUMENT_SOURCES = [{ key: 'file', label: 'Choose file (PDF or photo)', icon: 'folder' }] as const;

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic';

/** Opens the browser's file chooser. null when cancelled or the file isn't a PDF or photo. */
export function pickDocumentFile(_source?: string): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file || !ACCEPT.split(',').includes(file.type)) return resolve(null);
      resolve({ uri: URL.createObjectURL(file), mimeType: file.type, name: file.name });
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
