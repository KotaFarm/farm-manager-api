import { Image } from 'react-native';

/**
 * The web app leaves photos to the browser's own cache (photo answers say
 * how long to keep them). Phones keep them as files: savedPhotos.ts.
 */
export function savedUri(_url: string): string | null {
  return null;
}

const asked = new Set<string>();

/** Fetch photos ahead into the browser's cache, each once while the page is open. */
export function saveAhead(urls: string[]): void {
  for (const u of urls) {
    if (!/\/v1\/photos\?/.test(u) || asked.has(u)) continue;
    asked.add(u);
    Promise.resolve(Image.prefetch(u)).catch(() => asked.delete(u));
  }
}

/** Nothing of ours to delete in the browser. */
export function forgetSavedPhotos(): void {}

export function useSavedPhoto(url: string | undefined): { uri: string | undefined; failed: () => boolean } {
  return { uri: url, failed: () => false };
}
