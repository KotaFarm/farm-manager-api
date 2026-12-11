import { Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import type { Permission } from '../../common/auth/permissions';
import type { DeletionKind } from '../../common/utils/deletions';
import { CatalogService } from '../catalog/catalog.service';
import { CropsService } from '../crops/crops.service';
import { ExpensesService } from '../expenses/expenses.service';
import { PlantingsService } from '../plantings/plantings.service';
import { SalesService } from '../sales/sales.service';
import { RecordsRepository } from './records.repository';

/** Most rows of each kind in one copy (years of records for one farm). */
export const SNAPSHOT_LIMIT = 2000;

/**
 * "What changed since" looks this far back before the phone's `since`, so
 * a save that was still running (or a server whose clock is a little
 * behind) when that copy was made is never missed. Seeing a row twice is
 * harmless: the phone replaces it by id.
 */
export const SINCE_OVERLAP_MS = 2 * 60 * 1000;

/**
 * A phone that last synced longer ago than this gets the whole copy again.
 * Must stay below `DELETIONS_KEEP_DAYS` so no pruned delete is ever missed.
 */
export const FULL_SYNC_AFTER_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Everything the owner's Sales (and Expenses), Plantings and Trees screens show, in one
 * request: the phone saves it and works from that copy, even offline.
 */
@Injectable()
export class RecordsService {
  constructor(
    private readonly sales: SalesService,
    private readonly plantings: PlantingsService,
    private readonly crops: CropsService,
    private readonly catalog: CatalogService,
    private readonly repo: RecordsRepository,
    private readonly expenses: ExpensesService,
  ) {}

  /**
   * Each section follows the same permissions as its own list endpoint;
   * a section the caller can't see comes back empty (and costs no query).
   *
   * With `since` (the `at` of the phone's last copy, at most
   * `FULL_SYNC_AFTER_DAYS` old) only rows saved or changed since come back,
   * with the ids of deleted sales and plantings, and `full: false`: the
   * phone replaces rows by id and drops the deleted ones. Crops and fields
   * are small and always whole. Otherwise (or when a section has so many
   * changes it would be cut off) the whole copy comes back with
   * `full: true` and the phone replaces what it had.
   */
  async snapshot(ctx: FarmContext, since?: string) {
    const now = new Date();
    const from = since ? new Date(new Date(since).getTime() - SINCE_OVERLAP_MS) : undefined;
    if (from && now.getTime() - from.getTime() <= FULL_SYNC_AFTER_DAYS * DAY_MS) {
      const changes = await this.copy(ctx, now, from);
      const cut = [changes.sales, changes.plantings, changes.checks, changes.expenses].some((rows) => rows.length >= SNAPSHOT_LIMIT);
      if (!cut) return changes;
    }
    return this.copy(ctx, now);
  }

  private async copy(ctx: FarmContext, now: Date, from?: Date) {
    const has = (...any: Permission[]) => any.some((p) => ctx.permissions.includes(p));
    const none = Promise.resolve([]);
    // Expenses: Owners and Managers only, like their own endpoints (sales:write, members only).
    const spends = has('sales:write') && ctx.principal.kind === 'member';
    const kinds: DeletionKind[] = [
      ...(has('sales:read') ? ['sale' as const] : []),
      ...(has('field:read') ? ['planting' as const] : []),
      ...(spends ? ['expense' as const] : []),
    ];
    const [sales, customers, plantings, trees, checks, crops, zones, deletions, expenses] = await Promise.all([
      has('sales:read') ? this.sales.recent(ctx, SNAPSHOT_LIMIT, from) : none,
      has('sales:read') ? this.sales.listCustomers(ctx, true, from) : none,
      has('field:read') ? this.plantings.listPlantings(ctx, { limit: SNAPSHOT_LIMIT }, from) : none,
      has('field:read') ? this.plantings.listTrees(ctx, {}, from) : none,
      has('field:read') ? this.plantings.listAllChecks(ctx, SNAPSHOT_LIMIT, from) : none,
      this.crops.list(ctx.farmId),
      this.catalog.listZones(ctx.farmId),
      from ? this.repo.deletedSince(ctx.farmId, kinds, from) : Promise.resolve([] as { kind: string; recordId: bigint }[]),
      spends ? this.expenses.recent(ctx, SNAPSHOT_LIMIT, from) : none,
    ]);
    const deletedOf = (kind: DeletionKind) => deletions.filter((d) => d.kind === kind).map((d) => d.recordId.toString());
    return {
      at: now.toISOString(),
      full: !from,
      sales,
      customers,
      plantings,
      trees,
      checks,
      crops,
      zones,
      expenses,
      deleted: { sales: deletedOf('sale'), plantings: deletedOf('planting'), expenses: deletedOf('expense') },
    };
  }
}
