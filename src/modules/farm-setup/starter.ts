/**
 * Work types a new farm starts with (the same list Kovana began with), so
 * workers can log work on day one. Owners rename, hide or add more under
 * More → Farm setup → Work types. Icons are keys the app draws.
 */
export const STARTER_WORK_TYPES: ReadonlyArray<{ name: string; localName: string; icon: string }> = [
  { name: 'Irrigation', localName: 'सिंचाई', icon: 'irrigation' },
  { name: 'Weeding', localName: 'निराई', icon: 'weeding' },
  { name: 'Harvesting', localName: 'कटाई', icon: 'harvesting' },
  { name: 'Planting', localName: 'रोपाई', icon: 'planting' },
  { name: 'Land Prep', localName: 'खेत तैयारी', icon: 'land-prep' },
  { name: 'Pest Control', localName: 'कीट नियंत्रण', icon: 'pest-control' },
  { name: 'Construction', localName: 'निर्माण', icon: 'construction' },
  { name: 'Pruning', localName: 'छंटाई', icon: 'pruning' },
  { name: 'Maintenance', localName: 'रखरखाव', icon: 'maintenance' },
  { name: 'Other', localName: 'अन्य', icon: 'other' },
];

/** "Green Acres Farm!" → "green-acres-farm"; names with no Latin letters → "farm". */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug || 'farm';
}

/** The first of base, base-2, base-3… not in `taken`. */
export function freeSlug(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Trimmed, blanks dropped, case-insensitive duplicates dropped (first kept). */
export function cleanNames(names: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names ?? []) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** True for a time zone this server knows, e.g. "Asia/Kolkata". */
export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
