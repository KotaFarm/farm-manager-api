import { describe, expect, it, vi } from 'vitest';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { CatalogService } from '../../../src/modules/catalog/catalog.service';
import type { CropsService } from '../../../src/modules/crops/crops.service';
import type { PlantingsService } from '../../../src/modules/plantings/plantings.service';
import { RecordsController } from '../../../src/modules/records/records.controller';
import { RecordsRepository } from '../../../src/modules/records/records.repository';
import { FULL_SYNC_AFTER_DAYS, RecordsService, SINCE_OVERLAP_MS, SNAPSHOT_LIMIT } from '../../../src/modules/records/records.service';
import { DELETIONS_KEEP_DAYS } from '../../../src/common/utils/deletions';
import { check } from '../../helpers/validate';
import { RecordsQueryDto } from '../../../src/modules/records/records.dto';
import { mockPrisma } from '../../helpers/mocks';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { SalesService } from '../../../src/modules/sales/sales.service';
import type { ExpensesService } from '../../../src/modules/expenses/expenses.service';

const ctx: FarmContext = {
  farmId: 'f1',
  role: 'manager',
  permissions: ['sales:read', 'field:read'],
  principal: { kind: 'member', userId: 'u1' },
};

function setup() {
  const sales = { recent: vi.fn(async () => ['sale']), listCustomers: vi.fn(async () => ['customer']) };
  const plantings = {
    listPlantings: vi.fn(async () => ['planting']),
    listTrees: vi.fn(async () => ['tree']),
    listAllChecks: vi.fn(async () => ['check']),
  };
  const crops = { list: vi.fn(async () => ['crop']) };
  const catalog = { listZones: vi.fn(async () => ['zone']) };
  const expenses = { recent: vi.fn(async (): Promise<unknown[]> => ['expense']) };
  const repo = {
    deletedSince: vi.fn(async (): Promise<{ kind: string; recordId: bigint }[]> => [
      { kind: 'sale', recordId: 4n }, { kind: 'planting', recordId: 9n }, { kind: 'sale', recordId: 5n },
    ]),
  };
  const svc = new RecordsService(
    sales as unknown as SalesService,
    plantings as unknown as PlantingsService,
    crops as unknown as CropsService,
    catalog as unknown as CatalogService,
    repo as unknown as RecordsRepository,
    expenses as unknown as ExpensesService,
  );
  return { svc, sales, plantings, crops, catalog, repo, expenses };
}

describe('RecordsService', () => {
  it("gathers the owner's sales, customers, plantings, trees, checks, crops and zones in one go", async () => {
    const { svc, sales, plantings, crops, catalog, repo } = setup();
    const out = await svc.snapshot(ctx);
    expect(out).toEqual({
      at: expect.any(String), full: true,
      sales: ['sale'], customers: ['customer'], plantings: ['planting'], trees: ['tree'], checks: ['check'], crops: ['crop'], zones: ['zone'],
      expenses: [],
      deleted: { sales: [], plantings: [], expenses: [] },
    });
    expect(sales.recent).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT, undefined);
    expect(sales.listCustomers).toHaveBeenCalledWith(ctx, true, undefined);
    expect(plantings.listPlantings).toHaveBeenCalledWith(ctx, { limit: SNAPSHOT_LIMIT }, undefined);
    expect(plantings.listTrees).toHaveBeenCalledWith(ctx, {}, undefined);
    expect(plantings.listAllChecks).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT, undefined);
    expect(repo.deletedSince).not.toHaveBeenCalled();
    expect(crops.list).toHaveBeenCalledWith('f1');
    expect(catalog.listZones).toHaveBeenCalledWith('f1');
  });

  it('leaves out what the caller may not see, without asking the database', async () => {
    const { svc, sales, plantings } = setup();
    const out = await svc.snapshot({ ...ctx, permissions: ['field:read'] });
    expect(out).toMatchObject({ sales: [], customers: [], plantings: ['planting'], trees: ['tree'], checks: ['check'], crops: ['crop'], zones: ['zone'] });
    expect(sales.recent).not.toHaveBeenCalled();
    expect(sales.listCustomers).not.toHaveBeenCalled();
    expect(plantings.listPlantings).toHaveBeenCalled();

    const seller = await setup().svc.snapshot({ ...ctx, permissions: ['sales:read'] });
    expect(seller).toMatchObject({ sales: ['sale'], customers: ['customer'], plantings: [], trees: [], checks: [] });
  });

  it('adds expenses only for members who may write sales (Owners and Managers), with their deletes', async () => {
    const manager = { ...ctx, permissions: ['sales:read', 'sales:write', 'field:read', 'field:write'] } as FarmContext;
    const { svc, expenses, repo } = setup();
    repo.deletedSince.mockResolvedValueOnce([{ kind: 'expense', recordId: 7n }]);
    const since = new Date(Date.now() - 60_000);
    const out = await svc.snapshot(manager, since.toISOString());
    expect(out).toMatchObject({ expenses: ['expense'], deleted: { expenses: ['7'] } });
    const from = new Date(since.getTime() - SINCE_OVERLAP_MS);
    expect(expenses.recent).toHaveBeenCalledWith(manager, SNAPSHOT_LIMIT, from);
    expect(repo.deletedSince).toHaveBeenCalledWith('f1', ['sale', 'planting', 'expense'], from);

    // A viewer (read only) or a worker never gets them.
    const viewer = setup();
    expect((await viewer.svc.snapshot(ctx)).expenses).toEqual([]);
    const worker = setup();
    await worker.svc.snapshot({ ...manager, principal: { kind: 'worker', workerId: 'w1', name: 'R' } });
    expect(worker.expenses.recent).not.toHaveBeenCalled();
    expect(viewer.expenses.recent).not.toHaveBeenCalled();

    // Too many changed expenses: the whole copy instead.
    const busy = setup();
    busy.expenses.recent.mockResolvedValueOnce(Array.from({ length: SNAPSHOT_LIMIT }, () => 'row'));
    expect((await busy.svc.snapshot(manager, new Date().toISOString())).full).toBe(true);
  });

  it('with since, answers only changes (looking 2 minutes further back) and the deleted ids', async () => {
    const { svc, sales, plantings, crops, repo } = setup();
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const from = new Date(since.getTime() - SINCE_OVERLAP_MS);
    const out = await svc.snapshot(ctx, since.toISOString());
    expect(out).toMatchObject({ full: false, sales: ['sale'], crops: ['crop'], deleted: { sales: ['4', '5'], plantings: ['9'] } });
    expect(new Date(out.at).getTime()).toBeGreaterThan(since.getTime());
    expect(sales.recent).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT, from);
    expect(sales.listCustomers).toHaveBeenCalledWith(ctx, true, from);
    expect(plantings.listPlantings).toHaveBeenCalledWith(ctx, { limit: SNAPSHOT_LIMIT }, from);
    expect(plantings.listTrees).toHaveBeenCalledWith(ctx, {}, from);
    expect(plantings.listAllChecks).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT, from);
    expect(crops.list).toHaveBeenCalledTimes(1);
    expect(repo.deletedSince).toHaveBeenCalledWith('f1', ['sale', 'planting'], from);

    const fieldOnly = setup();
    await fieldOnly.svc.snapshot({ ...ctx, permissions: ['field:read'] }, since.toISOString());
    expect(fieldOnly.repo.deletedSince).toHaveBeenCalledWith('f1', ['planting'], from);
  });

  it('sends the whole copy when the last one is too old (deletes may be pruned) or a section would be cut off', async () => {
    expect(FULL_SYNC_AFTER_DAYS).toBeLessThan(DELETIONS_KEEP_DAYS);
    const old = setup();
    const out = await old.svc.snapshot(ctx, new Date(Date.now() - (FULL_SYNC_AFTER_DAYS + 1) * 86_400_000).toISOString());
    expect(out.full).toBe(true);
    expect(old.sales.recent).toHaveBeenCalledTimes(1);
    expect(old.sales.recent).toHaveBeenCalledWith(ctx, SNAPSHOT_LIMIT, undefined);

    for (const section of ['recent', 'listPlantings', 'listAllChecks'] as const) {
      const busy = setup();
      const many = Array.from({ length: SNAPSHOT_LIMIT }, () => 'row');
      if (section === 'recent') busy.sales.recent.mockResolvedValueOnce(many);
      else busy.plantings[section].mockResolvedValueOnce(many);
      const again = await busy.svc.snapshot(ctx, new Date().toISOString());
      expect(again.full).toBe(true);
      expect(busy.crops.list).toHaveBeenCalledTimes(2);
    }
  });

  it('the repository reads deletions of the asked kinds for the farm', async () => {
    const prisma = mockPrisma();
    const since = new Date('2026-12-01');
    await new RecordsRepository(prisma as unknown as PrismaService).deletedSince('f1', ['sale'], since);
    expect(prisma.deletion.findMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', kind: { in: ['sale'] }, deletedAt: { gt: since } },
      select: { kind: true, recordId: true },
    });
  });

  it('the controller hands the farm and since to the service; since must be a date', async () => {
    const svc = { snapshot: vi.fn(async () => 'snap') };
    expect(await new RecordsController(svc as unknown as RecordsService).snapshot(ctx, {})).toBe('snap');
    expect(svc.snapshot).toHaveBeenCalledWith(ctx, undefined);
    await new RecordsController(svc as unknown as RecordsService).snapshot(ctx, { since: '2026-12-01T00:00:00Z' });
    expect(svc.snapshot).toHaveBeenLastCalledWith(ctx, '2026-12-01T00:00:00Z');
    expect((await check(RecordsQueryDto, { since: '2026-12-01T00:00:00.000Z' })).errors).toHaveLength(0);
    expect((await check(RecordsQueryDto, { since: 'yesterday' })).errors).toHaveLength(1);
  });
});
