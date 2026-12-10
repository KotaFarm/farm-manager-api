import { personLabel } from '../../common/utils/audit';
import type { Principal } from '../../common/auth/principal';
import type { HarvestRecord } from './harvests.repository';

/** Kilograms, rounded to 2 decimals (avoids 0.1 + 0.2 noise). */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Who entered it: the worker's name, else the member's name or email. */
export function enteredByLabel(h: HarvestRecord): string {
  return h.worker?.name ?? h.enteredBy?.fullName ?? h.enteredBy?.email ?? 'Unknown';
}

/** API shape of a harvest. */
export function toHarvestView(h: HarvestRecord) {
  return {
    id: h.id,
    harvestDate: h.harvestDate,
    crop: h.crop,
    weightKg: Number(h.weightKg),
    quality: h.quality,
    notes: h.notes,
    clientId: h.clientId,
    worker: h.worker,
    enteredBy: h.enteredBy,
    enteredByLabel: enteredByLabel(h),
    editedByLabel: personLabel(h.editedBy),
    updatedAt: h.updatedAt,
    version: h.version,
    photos: h.photos.map((p) => ({ url: p.url, caption: p.caption })),
    createdAt: h.createdAt,
  };
}

export type HarvestView = ReturnType<typeof toHarvestView>;

/**
 * A harvest as anyone on the farm sees it in the farm's list (`GET
 * /harvests/farm`, workers included): what, how much, who, when and the
 * photos, so nobody enters the same picking twice. Never the note (it can
 * hold private remarks) or ids of people. `mine`: the caller entered it.
 */
export function toFarmHarvestView(h: HarvestRecord, principal: Principal) {
  const mine = principal.kind === 'worker' ? h.worker?.id === principal.workerId : !h.worker && h.enteredBy?.id === principal.userId;
  return {
    id: h.id,
    harvestDate: h.harvestDate,
    crop: h.crop,
    weightKg: Number(h.weightKg),
    quality: h.quality,
    enteredByLabel: enteredByLabel(h),
    photos: h.photos.map((p) => ({ url: p.url, caption: p.caption })),
    createdAt: h.createdAt,
    mine,
  };
}
