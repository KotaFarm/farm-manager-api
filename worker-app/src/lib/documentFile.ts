import { pickFromGallery, pickPhoto } from './device';
import type { PickedFile } from './useFarmDocuments';

/** Ways to add a document's file on this platform. Phones: a photo of the paper (PDFs need the web app for now). */
export const DOCUMENT_SOURCES = [
  { key: 'camera', label: 'Take photo', icon: 'camera' },
  { key: 'gallery', label: 'From gallery', icon: 'image' },
] as const;

/** A photo of the paper, from the camera or the gallery. null when cancelled. */
export async function pickDocumentFile(source: string): Promise<PickedFile | null> {
  if (source === 'camera') {
    const photo = await pickPhoto();
    return photo ? { uri: photo.uri, mimeType: photo.mimeType } : null;
  }
  const [photo] = await pickFromGallery();
  return photo ? { uri: photo.uri, mimeType: photo.mimeType } : null;
}
