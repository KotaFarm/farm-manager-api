import { Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import type { Permission } from '../../common/auth/permissions';
import { CatalogService } from '../catalog/catalog.service';
import { CropsService } from '../crops/crops.service';
import { PlantingsService } from '../plantings/plantings.service';
import { SalesService } from '../sales/sales.service';

/** Most rows of each kind in one copy (years of records for one farm). */
export const SNAPSHOT_LIMIT = 2000;

/**
 * Everything the owner's Sales, Plantings and Trees screens show, in one
 * request: the phone saves it and works from that copy, even offline.
 */
@Injectable()
export class RecordsService {
  constructor(
    private readonly sales: SalesService,
    private readonly plantings: PlantingsService,
    private readonly crops: CropsService,
    private readonly catalog: CatalogService,
  ) {}

  /**
   * Each section follows the same permissions as its own list endpoint;
   * a section the caller can't see comes back empty (and costs no query).
   */
  async snapshot(ctx: FarmContext) {
    const has = (...any: Permission[]) => any.some((p) => ctx.permissions.includes(p));
    const none = Promise.resolve([]);
    const [sales, customers, plantings, trees, checks, crops, zones] = await Promise.all([
      has('sales', 'reports') ? this.sales.list(ctx, { limit: SNAPSHOT_LIMIT }) : none,
      has('sales') ? this.sales.listCustomers(ctx, true) : none,
      has('plantings', 'reports') ? this.plantings.listPlantings(ctx, { limit: SNAPSHOT_LIMIT }) : none,
      has('plantings', 'reports', 'setup.manage') ? this.plantings.listTrees(ctx, {}) : none,
      has('plantings', 'reports') ? this.plantings.listAllChecks(ctx, SNAPSHOT_LIMIT) : none,
      this.crops.list(ctx.farmId),
      this.catalog.listZones(ctx.farmId),
    ]);
    return { at: new Date().toISOString(), sales, customers, plantings, trees, checks, crops, zones };
  }
}
