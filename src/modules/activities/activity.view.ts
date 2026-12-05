import type { ActivityRecord } from './activities.repository';

/** Labour-hours, rounded to 2 decimals (avoids 0.1 + 0.2 noise). */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Decimal / null from the database → number / null for JSON. */
function num(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/** Who did it: the worker's name, else the temporary hire's ("Other"), else the member's name or email. */
export function enteredByLabel(a: ActivityRecord): string {
  return a.worker?.name ?? a.otherWorker ?? a.enteredBy?.fullName ?? a.enteredBy?.email ?? 'Unknown';
}

/** API shape of a work-log entry. Keeps the fields the web app already reads. */
export function toActivityView(a: ActivityRecord) {
  const lines = a.lines.map((l) => {
    const hoursEach = Number(l.hoursEach);
    return {
      id: l.id,
      activityType: l.activityType,
      zone: l.zone,
      workerCount: l.workerCount,
      hoursEach,
      labourHours: round2(l.workerCount * hoursEach),
      notes: l.notes,
    };
  });
  return {
    id: a.id,
    activityDate: a.activityDate,
    description: a.description,
    clientId: a.clientId,
    worker: a.worker,
    /** A temporary hire's name ("Other" on Add work); null otherwise. */
    otherWorker: a.otherWorker,
    enteredBy: a.enteredBy,
    enteredByLabel: enteredByLabel(a),
    latitude: num(a.latitude),
    longitude: num(a.longitude),
    photos: a.photos.map((p) => ({ url: p.url, caption: p.caption })),
    lines,
    labourHours: round2(lines.reduce((sum, l) => sum + l.labourHours, 0)),
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    /** Send it back as If-Match when fixing the entry. */
    version: a.version,
  };
}

export type ActivityView = ReturnType<typeof toActivityView>;
