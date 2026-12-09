import { Directory, File, Paths } from 'expo-file-system';

/**
 * Where waiting photos live until they are sent (iPhone / Android). The
 * camera writes to a cache folder the phone may empty when storage runs
 * low, so each photo is moved into the app's own documents folder, which
 * the phone never clears. The web version is photoFiles.web.ts.
 */
const FOLDER = 'waiting-photos';

function folder(): Directory {
  const dir = new Directory(Paths.document, FOLDER);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Move a just-taken photo (or video: `ext` mp4, mov…) somewhere safe;
 * returns its new address. Keeps the old one if that fails.
 */
export async function keepPhoto(uri: string, name: string, ext = 'jpg'): Promise<string> {
  try {
    const target = new File(folder(), `${name}.${ext}`);
    await new File(uri).move(target);
    return target.uri;
  } catch {
    return uri;
  }
}

/** The photo's bytes. Throws if the phone no longer has it. */
export async function readPhoto(uri: string): Promise<Blob> {
  return (await fetch(uri)).blob();
}

/** How big a kept file is, in bytes (0 when unknown). */
export async function fileBytes(uri: string): Promise<number> {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

/** Delete a kept photo once it has been sent (never throws). */
export async function forgetPhoto(uri: string): Promise<void> {
  try {
    if (!uri.includes(`/${FOLDER}/`)) return;
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone: nothing to do.
  }
}

/** An address an <Image> can show. On phones the file address works as is. */
export function useShownUri(uri: string): string | undefined {
  return uri;
}
