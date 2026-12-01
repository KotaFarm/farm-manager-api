/**
 * Turns the AppSheet "Daily Work" and "Photos" tabs into work-log entries.
 * Pure: no database or files. scripts/import-appsheet-daily-work.ts does I/O.
 */
import { type Cell, type Row, appSheetImagePath, parseDate, text } from './appsheet';

/** "Harvesting , Planting " → ["Harvesting", "Planting"]. */
export function splitMulti(cell: Cell): string[] {
  return text(cell)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** AppSheet's catch-all zone: the line gets no zone. */
const NO_ZONE = 'other';
/** Category used when a row has none. */
const FALLBACK_TYPE = 'Other';

export interface PlannedLine {
  activityTypeId: bigint;
  zoneId: bigint | null;
}

export interface PlannedEntry {
  appSheetId: string;
  clientId: string;
  activityDate: Date;
  description: string | null;
  lines: PlannedLine[];
  /** AppSheet photo paths ("Daily Work_Images/…jpg"), main photo first. */
  photos: string[];
}

export interface DailyWorkPlan {
  entries: PlannedEntry[];
  /** Category / zone names with no matching activity type / zone. */
  unknownTypes: string[];
  unknownZones: string[];
  /** Photos-tab rows whose WorkID is not a Daily Work row. */
  orphanPhotos: string[];
}

/** Name (any case) → id, for activity types or zones. */
export function nameIndex(items: { id: bigint; name: string }[]): Map<string, bigint> {
  return new Map(items.map((i) => [i.name.trim().toLowerCase(), i.id]));
}

/**
 * Plan every Daily Work row. Each row becomes one entry with one line per
 * category × zone pair. AppSheet never recorded people or hours, so lines
 * are 0 people × 0 hours (callers set that): they show under the right type
 * and zone without adding labour.
 */
export function planDailyWork(
  rows: Row[],
  photoRows: Row[],
  types: Map<string, bigint>,
  zones: Map<string, bigint>,
): DailyWorkPlan {
  const unknownTypes = new Set<string>();
  const unknownZones = new Set<string>();
  const extraPhotos = new Map<string, string[]>();
  for (const p of photoRows) {
    const image = appSheetImagePath(p['Image']);
    if (!image) continue;
    const workId = text(p['WorkID']);
    extraPhotos.set(workId, [...(extraPhotos.get(workId) ?? []), image]);
  }

  const entries = rows.map((r): PlannedEntry => {
    const appSheetId = text(r['ID']);
    if (!appSheetId) throw new Error(`A Daily Work row has no ID: ${JSON.stringify(r)}`);

    const categories = splitMulti(r['Category']);
    const typeIds: bigint[] = [];
    for (const c of categories.length ? categories : [FALLBACK_TYPE]) {
      const id = types.get(c.toLowerCase());
      if (id === undefined) unknownTypes.add(c);
      else if (!typeIds.includes(id)) typeIds.push(id);
    }

    const zoneIds: (bigint | null)[] = [];
    for (const z of splitMulti(r['Zone'])) {
      if (z.toLowerCase() === NO_ZONE) continue;
      const id = zones.get(z.toLowerCase());
      if (id === undefined) unknownZones.add(z);
      else if (!zoneIds.includes(id)) zoneIds.push(id);
    }
    if (!zoneIds.length) zoneIds.push(null);

    const main = appSheetImagePath(r['Photo']);
    const photos = [...(main ? [main] : []), ...(extraPhotos.get(appSheetId) ?? [])];
    extraPhotos.delete(appSheetId);

    return {
      appSheetId,
      clientId: `appsheet:daily:${appSheetId}`,
      activityDate: parseDate(r['Timestamp']),
      description: text(r['Description']) || null,
      lines: typeIds.flatMap((activityTypeId) => zoneIds.map((zoneId) => ({ activityTypeId, zoneId }))),
      photos: [...new Set(photos)],
    };
  });

  return {
    entries,
    unknownTypes: [...unknownTypes],
    unknownZones: [...unknownZones],
    orphanPhotos: [...extraPhotos.values()].flat(),
  };
}
