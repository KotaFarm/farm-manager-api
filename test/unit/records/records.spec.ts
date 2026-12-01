import { describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { CatalogService } from '../../../src/modules/catalog/catalog.service';
import type { CropsService } from '../../../src/modules/crops/crops.service';
import type { PlantingsService } from '../../../src/modules/plantings/plantings.service';
import { RecordsController } from '../../../src/modules/records/records.controller';
import { RecordsService, SNAPSHOT_LIMIT } from '../../../src/modules/records/records.service';
import type { SalesService } from '../../../src/modules/sales/sales.service';

const ctx: FarmContext = {
  farmId: 'f1',
  role: 'manager',
  permissions: ['sales', 'plantings', 'reports'],
  principal: { kind: 'member', userId: 'u1' },
};

function setup() {
  const sales = { list: vi.fn(async () => ['sale']), listCustomers: vi.fn(async () => ['customer']) };
  const plantings = {
    listPlantings: vi.fn(async () => ['planting']),
    listTrees: vi.fn(async () => ['tree']),
    listAllChecks: vi.fn(async () => ['check']),
  };
  const crops = { list: vi.fn(async () => ['crop']) };
  const catalog = { listZones: vi.fn(async () => ['zone']) };
  const svc = new RecordsService(
    sales as unknown as SalesService,
    plantings as unknown as PlantingsService,
    crops as unknown as CropsService,
    catalog as unknown as CatalogService,
  );
  return { svc, sales, plantings, crops, catalog };
}

describe('RecordsService', () => {
  it("gathers the owner's sales, customers, plantings, trees, checks, crops and zones in one go", async () => {
    const { svc, sales, plantings, crops, catalog } = setup();
    const out = await svc.snapshot(ctx);
    expect(out).toEqual({
      at: expect.any(String),
      sales: ['sale'], customers: ['customer'], plantings: ['planting'], trees: ['tree'], checks: ['check'], crops: ['crop'], zones: ['zone'],
    });
    expect(sales.list).toHaveBeenCalledWith(ctx, { limit: SNAPSHOT_LIMIT });
    expect(sales.listCustomers).toHaveBeenCalledWith(ctx, true);
    expect(plantings.listPlantings).toHaveBeenCalledWith(ctx, { limit: SNAPSHOT_LIMIT });
    expect(plantings.listTrees).toHaveBeenCalledWith(ctx, {});
    expect(plantings.listAllChecks).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT);
    expect(crops.list).toHaveBeenCalledWith('f1');
    expect(catalog.listZones).toHaveBeenCalledWith('f1');
  });

  it('leaves out what the caller may not see, without asking the database', async () => {
    const { svc, sales, plantings } = setup();
    const out = await svc.snapshot({ ...ctx, permissions: ['setup.manage'] });
    expect(out).toMatchObject({ sales: [], customers: [], plantings: [], trees: ['tree'], checks: [], crops: ['crop'], zones: ['zone'] });
    expect(sales.list).not.toHaveBeenCalled();
    expect(sales.listCustomers).not.toHaveBeenCalled();
    expect(plantings.listPlantings).not.toHaveBeenCalled();
    expect(plantings.listAllChecks).not.toHaveBeenCalled();

    const seller = await setup().svc.snapshot({ ...ctx, permissions: ['sales'] });
    expect(seller).toMatchObject({ sales: ['sale'], customers: ['customer'], plantings: [], trees: [], checks: [] });
  });

  it('the controller hands the farm to the service', async () => {
    const svc = { snapshot: vi.fn(async () => 'snap') };
    expect(await new RecordsController(svc as unknown as RecordsService).snapshot(ctx)).toBe('snap');
    expect(svc.snapshot).toHaveBeenCalledWith(ctx);
  });
});
