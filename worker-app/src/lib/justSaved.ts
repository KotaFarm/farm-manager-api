/**
 * The entry a worker just saved, handed from Add work / Add harvest to the
 * home screen, which shows "Saved · Undo" for it once (`takeJustSaved`).
 * Kept in memory only: after a restart there is nothing to undo, and the
 * pencil on the entry (24-hour fix window) still works.
 */
export interface JustSaved {
  clientId: string;
  /** "Weeding · Okra Field", "Okra · 2.5 kg". */
  label: string;
}

let last: JustSaved | null = null;

export function markJustSaved(entry: JustSaved): void {
  last = entry;
}

/** The entry just saved, once; null afterwards. */
export function takeJustSaved(): JustSaved | null {
  const entry = last;
  last = null;
  return entry;
}
