import type { NotificationsService } from '../../../src/modules/notifications/notifications.service';
import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SalesService, toSaleView } from '../../../src/modules/sales/sales.service';
import { SalesRepository, type SaleRecord } from '../../../src/modules/sales/sales.repository';
import {
  CustomersController,
  SalesController,
  SalesReportsController,
} from '../../../src/modules/sales/sales.controller';
import {
  CreateCustomerDto,
  CreateSaleDto,
  SaleQueryDto,
  SaleReportQueryDto,
  UpdateCustomerDto,
  UpdateSaleDto,
} from '../../../src/modules/sales/dto/sale.dto';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';
import { Prisma } from '@prisma/client';
import { decodeCursor } from '../../../src/common/utils/query.dto';
import type { PriceGroupRow } from '../../../src/modules/sales/sale-prices.logic';

const ownerCtx: FarmContext = { farmId: 'f1', role: 'admin', permissions: [], principal: { kind: 'member', userId: 'u1', email: 'o@x.y' } };
const workerCtx: FarmContext = { farmId: 'f1', role: 'worker', permissions: ['field:write', 'field:read'], principal: { kind: 'worker', workerId: 'w1', name: 'R' } };

const cowpea = { id: 9n, name: 'Cowpea', localName: 'लोबिया' };
const ravi = { id: 5n, name: 'Ravi' };
const stamp = new Date('2026-08-03T10:00:00Z');
const customer = {
  id: 5n, name: 'Ravi', phone: '9000000002', location: 'Kota', active: true,
  createdAt: stamp, updatedAt: stamp, enteredBy: { fullName: 'Gagan', email: 'o@x.y' }, editedBy: null,
};
const customerView = {
  id: 5n, name: 'Ravi', phone: '9000000002', location: 'Kota', active: true,
  createdAt: stamp, updatedAt: stamp, enteredByLabel: 'Gagan', editedByLabel: null,
};

function sale(over: Partial<SaleRecord> = {}): SaleRecord {
  return {
    id: 1n,
    farmId: 'f1',
    saleDate: new Date('2026-08-03T00:00:00Z'),
    cropId: 9n,
    quantityKg: '3' as never,
    amountInr: '120' as never,
    customerId: 5n,
    market: false,
    notes: null,
    clientId: 'client-123',
    createdBy: 'u1',
    createdAt: new Date('2026-08-03T10:00:00Z'),
    updatedAt: new Date('2026-08-03T10:00:00Z'),
    crop: cowpea,
    customer: ravi,
    enteredBy: { fullName: null, email: 'o@x.y' },
    editedBy: null,
    ...over,
  } as SaleRecord;
}

function makeService() {
  const repo = {
    create: vi.fn(async () => sale()),
    findByClientId: vi.fn(async (): Promise<SaleRecord | null> => null),
    findById: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 1n })),
    findCrop: vi.fn(async (): Promise<{ id: bigint } | null> => ({ id: 9n })),
    findCustomer: vi.fn(async (): Promise<typeof customer | null> => customer),
    update: vi.fn(async () => sale()),
    delete: vi.fn(async () => ({})),
    list: vi.fn(async (): Promise<SaleRecord[]> => [sale()]),
    reportGroups: vi.fn(async (): Promise<{ key: string; label: string; amountInr: number; quantityKg: number; count: number }[]> => []),
    priceGroups: vi.fn(async (): Promise<PriceGroupRow[]> => []),
    findCustomerByClientId: vi.fn(async (): Promise<typeof customer | null> => null),
    listCustomers: vi.fn(async () => [customer]),
    createCustomer: vi.fn(async () => customer),
    updateCustomer: vi.fn(async () => customer),
  };
  const notifications = { newSale: vi.fn() };
  return { repo, notifications, svc: new SalesService(repo as unknown as SalesRepository, notifications as unknown as NotificationsService) };
}

const base = { saleDate: '2026-08-03', cropId: '9', quantityKg: 3, amountInr: 120, customerId: '5' };

describe('SalesService.create', () => {
  it('saves a sale for the farm, crediting the member', async () => {
    const { svc, repo, notifications } = makeService();
    const v = await svc.create(ownerCtx, { ...base, notes: '  paid cash ', clientId: 'client-123' });
    expect(repo.create).toHaveBeenCalledWith({
      farmId: 'f1', saleDate: new Date('2026-08-03'), cropId: 9n, quantityKg: 3, amountInr: 120,
      customerId: 5n, market: undefined, notes: 'paid cash', clientId: 'client-123', createdBy: 'u1',
    });
    expect(v).toMatchObject({ amountInr: 120, quantityKg: 3, crop: cowpea, customer: ravi });
    expect(notifications.newSale).toHaveBeenCalledWith(ownerCtx, v);
  });

  it('allows a walk-in sale of other goods, and no member credit for other callers', async () => {
    const { svc, repo } = makeService();
    await svc.create(workerCtx, { saleDate: '2026-08-03', amountInr: 50, notes: '  ' });
    expect(repo.findCrop).not.toHaveBeenCalled();
    expect(repo.findCustomer).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ cropId: undefined, customerId: undefined, notes: undefined, createdBy: undefined }));
  });

  it('records a market sale, never with a buyer', async () => {
    const { svc, repo } = makeService();
    repo.create.mockResolvedValueOnce(sale({ customerId: null, customer: null, market: true }));
    const v = await svc.create(ownerCtx, { saleDate: '2026-08-03', amountInr: 900, market: true });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ market: true, customerId: undefined }));
    expect(v).toMatchObject({ market: true, customer: null });
    await expect(svc.create(ownerCtx, { ...base, market: true })).rejects.toThrow('A market sale has no buyer');
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('returns the saved sale on a retry', async () => {
    const { svc, repo, notifications } = makeService();
    repo.findByClientId.mockResolvedValueOnce(sale({ id: 7n }));
    expect((await svc.create(ownerCtx, { ...base, clientId: 'client-123' })).id).toBe(7n);
    expect(repo.create).not.toHaveBeenCalled();
    // A retry is not news.
    expect(notifications.newSale).not.toHaveBeenCalled();
  });

  it("rejects another farm's crop or customer", async () => {
    const { svc, repo } = makeService();
    repo.findCrop.mockResolvedValueOnce(null);
    await expect(svc.create(ownerCtx, base)).rejects.toThrow(BadRequestException);
    repo.findCustomer.mockResolvedValueOnce(null);
    await expect(svc.create(ownerCtx, base)).rejects.toThrow('Unknown customer');
  });

  it('keeps the first of two simultaneous copies', async () => {
    const { svc, repo } = makeService();
    repo.create.mockRejectedValueOnce({ code: 'P2002' });
    repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(sale({ id: 8n }));
    expect((await svc.create(ownerCtx, { ...base, clientId: 'client-123' })).id).toBe(8n);
  });

  it('rethrows other failures', async () => {
    const { svc, repo } = makeService();
    repo.create.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.create(ownerCtx, base)).rejects.toThrow('db down');
    repo.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.create(ownerCtx, base)).rejects.toEqual({ code: 'P2002' });
    repo.create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.create(ownerCtx, { ...base, clientId: 'client-123' })).rejects.toEqual({ code: 'P2002' });
  });
});

describe('SalesService reads, fixes and totals', () => {
  it('lists with filters and a default limit', async () => {
    const { svc, repo } = makeService();
    await svc.list(ownerCtx, { from: '2026-08-01', to: '2026-08-31', cropId: '9', customerId: '5' });
    expect(repo.list).toHaveBeenCalledWith(
      { farmId: 'f1', from: new Date('2026-08-01'), to: new Date('2026-08-31'), cropId: 9n, customerId: 5n },
      50,
      undefined,
    );
    await svc.list(ownerCtx, { limit: 5 });
    expect(repo.list).toHaveBeenLastCalledWith({ farmId: 'f1', from: undefined, to: undefined, cropId: undefined, customerId: undefined }, 5, undefined);
  });

  it('pages with a cursor when asked, and gives the records copy a plain list', async () => {
    const { svc, repo } = makeService();
    repo.list.mockResolvedValueOnce([sale({ id: 2n }), sale({ id: 1n })]);
    const page = (await svc.list(ownerCtx, { limit: 1, paged: true })) as { data: unknown[]; nextCursor: string };
    expect(page.data).toHaveLength(1);
    expect(decodeCursor(page.nextCursor).id).toBe(2n);
    await svc.list(ownerCtx, { limit: 1, paged: true, cursor: page.nextCursor });
    expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), 2, { date: new Date('2026-08-03'), id: 2n });
    expect(await svc.recent(ownerCtx, 2000)).toHaveLength(1);
    expect(repo.list).toHaveBeenLastCalledWith(expect.objectContaining({ farmId: 'f1', changedSince: undefined }), 2000);
    const since = new Date('2026-12-01');
    await svc.recent(ownerCtx, 2000, since);
    expect(repo.list).toHaveBeenLastCalledWith(expect.objectContaining({ farmId: 'f1', changedSince: since }), 2000);
  });

  it('fixes a sale, clearing fields with null', async () => {
    const { svc, repo } = makeService();
    await svc.update(ownerCtx, '1', { saleDate: '2026-08-04', cropId: '9', customerId: '5', amountInr: 100, quantityKg: null, notes: ' x ' });
    expect(repo.update).toHaveBeenCalledWith(1n, {
      saleDate: new Date('2026-08-04'), cropId: 9n, quantityKg: null, amountInr: 100, customerId: 5n, market: false, notes: 'x', updatedBy: 'u1',
    }, undefined);
    await svc.update(ownerCtx, '1', { cropId: null, customerId: null, notes: null });
    expect(repo.update).toHaveBeenLastCalledWith(1n, {
      saleDate: undefined, cropId: null, quantityKg: undefined, amountInr: undefined, customerId: null, market: undefined, notes: null, updatedBy: 'u1',
    }, undefined);
    await svc.update(ownerCtx, '1', {});
    expect(repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ cropId: undefined, customerId: undefined, notes: undefined }), undefined);
    await svc.update(ownerCtx, '1', { amountInr: 5 }, 2);
    expect(repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ amountInr: 5 }), 2);
    repo.update.mockRejectedValueOnce(Object.assign(new Error('gone'), { code: 'P2025' }));
    await expect(svc.update(ownerCtx, '1', { amountInr: 5 }, 2)).rejects.toMatchObject({ response: { code: 'EDIT_CONFLICT' } });
  });

  it('marking a market sale clears its buyer; a buyer and the market at once is refused', async () => {
    const { svc, repo } = makeService();
    await svc.update(ownerCtx, '1', { market: true });
    expect(repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ market: true, customerId: null }), undefined);
    await svc.update(ownerCtx, '1', { market: false, customerId: null });
    expect(repo.update).toHaveBeenLastCalledWith(1n, expect.objectContaining({ market: false, customerId: null }), undefined);
    repo.update.mockClear();
    await expect(svc.update(ownerCtx, '1', { market: true, customerId: '5' })).rejects.toThrow('A market sale has no buyer');
    expect(repo.update).not.toHaveBeenCalled();
    expect(toSaleView(sale()).market).toBe(false);
  });

  it('refuses to fix a missing sale or point it elsewhere', async () => {
    const { svc, repo } = makeService();
    repo.findById.mockResolvedValueOnce(null);
    await expect(svc.update(ownerCtx, '1', {})).rejects.toThrow(NotFoundException);
    repo.findCrop.mockResolvedValueOnce(null);
    await expect(svc.update(ownerCtx, '1', { cropId: '3' })).rejects.toThrow('Unknown crop');
    repo.findCustomer.mockResolvedValueOnce(null);
    await expect(svc.update(ownerCtx, '1', { customerId: '3' })).rejects.toThrow('Unknown customer');
  });

  it('deletes a sale of this farm only', async () => {
    const { svc, repo } = makeService();
    expect(await svc.remove(ownerCtx, '1')).toBeUndefined();
    expect(repo.delete).toHaveBeenCalledWith('f1', 1n);
    repo.findById.mockResolvedValueOnce(null);
    await expect(svc.remove(ownerCtx, '2')).rejects.toThrow(NotFoundException);
  });

  it('totals rupees and kilograms from the database, biggest first (ties by name)', async () => {
    const { svc, repo } = makeService();
    repo.reportGroups.mockResolvedValueOnce([
      { key: 'crop:9', label: 'Cowpea', amountInr: 120.1, quantityKg: '3.2' as never, count: 2 },
      { key: 'crop:none', label: 'Other goods', amountInr: '500' as never, quantityKg: 0, count: '1' as never },
    ]);
    const byCrop = await svc.report(ownerCtx, { groupBy: 'crop', from: '2026-08-01' });
    expect(byCrop).toEqual({
      groupBy: 'crop', from: '2026-08-01', to: null,
      totals: { amountInr: 620.1, quantityKg: 3.2, count: 3 },
      groups: [
        { key: 'crop:none', label: 'Other goods', amountInr: 500, quantityKg: 0, count: 1 },
        { key: 'crop:9', label: 'Cowpea', amountInr: 120.1, quantityKg: 3.2, count: 2 },
      ],
    });
    expect(repo.reportGroups).toHaveBeenCalledWith(expect.objectContaining({ farmId: 'f1', from: new Date('2026-08-01') }), 'crop');
    repo.reportGroups.mockResolvedValueOnce([
      { key: 'customer:5', label: 'Ravi', amountInr: 10, quantityKg: 0, count: 1 },
      { key: 'customer:6', label: 'Asha', amountInr: 10, quantityKg: 0, count: 1 },
    ]);
    expect((await svc.report(ownerCtx, { groupBy: 'customer' })).groups.map((g) => g.label)).toEqual(['Asha', 'Ravi']);
  });

  it('answers each crop\'s price by month from the farm\'s priced sales', async () => {
    const { svc, repo } = makeService();
    repo.priceGroups.mockResolvedValueOnce([
      { cropId: '9', name: 'Cowpea', localName: 'लोबिया', year: 2026, month: 8, amountInr: 1040, kg: 18.78, count: 7, low: 40, high: 60 },
    ]);
    const out = await svc.prices(ownerCtx);
    expect(repo.priceGroups).toHaveBeenCalledWith('f1');
    expect(out.crops[0]).toMatchObject({ cropId: '9', perKg: 55.38, best: [8] });
  });

  it('shows a sale without kilograms as null', () => {
    expect(toSaleView(sale({ quantityKg: null })).quantityKg).toBeNull();
  });

  it('says who added and who last edited a sale', () => {
    expect(toSaleView(sale())).toMatchObject({ enteredByLabel: 'o@x.y', editedByLabel: null });
    const v = toSaleView(sale({ enteredBy: null, editedBy: { fullName: 'Asha', email: null } } as never));
    expect(v).toMatchObject({ enteredByLabel: 'Unknown', editedByLabel: 'Asha', updatedAt: stamp });
  });
});

describe('SalesService customers', () => {
  it('lists active or all customers', async () => {
    const { svc, repo } = makeService();
    expect(await svc.listCustomers(ownerCtx, false)).toEqual([customerView]);
    expect(repo.listCustomers).toHaveBeenCalledWith('f1', false, undefined);
    const since = new Date('2026-12-01');
    await svc.listCustomers(ownerCtx, true, since);
    expect(repo.listCustomers).toHaveBeenLastCalledWith('f1', true, since);
  });

  it('adds a customer, trimming input, and returns the saved one on retry', async () => {
    const { svc, repo } = makeService();
    await svc.createCustomer(ownerCtx, { name: ' Ravi ', phone: ' 9000000002 ', location: ' ' });
    expect(repo.findCustomerByClientId).not.toHaveBeenCalled();
    expect(repo.createCustomer).toHaveBeenCalledWith({
      farmId: 'f1', name: 'Ravi', phone: '9000000002', location: undefined, clientId: undefined, createdBy: 'u1',
    });
    repo.findCustomerByClientId.mockResolvedValueOnce(customer);
    expect(await svc.createCustomer(ownerCtx, { name: 'Ravi', clientId: 'client-9' })).toEqual(customerView);
    expect(repo.createCustomer).toHaveBeenCalledTimes(1);
  });

  it('keeps the first of two simultaneous customer copies, rethrows the rest', async () => {
    const { svc, repo } = makeService();
    repo.createCustomer.mockRejectedValueOnce({ code: 'P2002' });
    repo.findCustomerByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(customer);
    expect(await svc.createCustomer(ownerCtx, { name: 'Ravi', clientId: 'client-9' })).toEqual(customerView);
    repo.createCustomer.mockRejectedValueOnce({ code: 'P2002' });
    await expect(svc.createCustomer(ownerCtx, { name: 'Ravi', clientId: 'client-9' })).rejects.toEqual({ code: 'P2002' });
    repo.createCustomer.mockRejectedValueOnce(new Error('db'));
    await expect(svc.createCustomer(ownerCtx, { name: 'Ravi' })).rejects.toThrow('db');
  });

  it('updates a customer of this farm, null clears', async () => {
    const { svc, repo } = makeService();
    await svc.updateCustomer(ownerCtx, '5', { name: ' S ', phone: null, location: ' Kota ', active: false });
    expect(repo.updateCustomer).toHaveBeenCalledWith(5n, { name: 'S', phone: null, location: 'Kota', active: false, updatedBy: 'u1' }, undefined);
    await svc.updateCustomer(ownerCtx, '5', { phone: ' ', location: null });
    expect(repo.updateCustomer).toHaveBeenLastCalledWith(5n, { name: undefined, phone: null, location: null, active: undefined, updatedBy: 'u1' }, undefined);
    await svc.updateCustomer(ownerCtx, '5', {});
    expect(repo.updateCustomer).toHaveBeenLastCalledWith(5n, { name: undefined, phone: undefined, location: undefined, active: undefined, updatedBy: 'u1' }, undefined);
    await svc.updateCustomer(ownerCtx, '5', { active: true }, 8);
    expect(repo.updateCustomer).toHaveBeenLastCalledWith(5n, expect.objectContaining({ active: true }), 8);
    repo.findCustomer.mockResolvedValueOnce(null);
    await expect(svc.updateCustomer(ownerCtx, '6', {})).rejects.toThrow(NotFoundException);
  });
});

describe('SalesRepository', () => {
  it('scopes every query to the farm', async () => {
    const prisma = mockPrisma();
    const repo = new SalesRepository(prisma as unknown as PrismaService);
    await repo.create({ farmId: 'f1', saleDate: new Date(), amountInr: 1 });
    expect(prisma.sale.create).toHaveBeenCalledWith(expect.objectContaining({ include: expect.any(Object) }));
    await repo.findByClientId('f1', 'c');
    expect(prisma.sale.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'c' } } }));
    await repo.findById('f1', 1n);
    expect(prisma.sale.findFirst).toHaveBeenCalledWith({ where: { id: 1n, farmId: 'f1' }, select: { id: true } });
    await repo.findCrop('f1', 2n);
    expect(prisma.crop.findFirst).toHaveBeenCalledWith({ where: { id: 2n, farmId: 'f1' }, select: { id: true } });
    await repo.update(1n, { amountInr: 5 });
    expect(prisma.sale.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1n }, data: { amountInr: 5, version: { increment: 1 } } }));
    await repo.update(1n, { amountInr: 5 }, 3);
    expect(prisma.sale.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 1n, version: 3 } }));
    await repo.delete('f1', 1n);
    expect(prisma.sale.delete).toHaveBeenCalledWith({ where: { id: 1n } });
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'sale', recordId: 1n } });
    expect(prisma.deletion.deleteMany).toHaveBeenCalledWith({ where: { farmId: 'f1', deletedAt: { lt: expect.any(Date) } } });
    await repo.list({ farmId: 'f1' }, 10);
    expect(prisma.sale.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', cropId: undefined, customerId: undefined, saleDate: undefined },
      orderBy: [{ saleDate: 'desc' }, { id: 'desc' }], take: 10,
    }));
    const from = new Date('2026-08-01');
    await repo.list({ farmId: 'f1', from }, 10, { date: from, id: 3n });
    expect(prisma.sale.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({
      saleDate: { gte: from, lte: undefined },
      OR: [{ saleDate: { lt: from } }, { saleDate: from, id: { lt: 3n } }],
    }) }));

    prisma.$queryRaw.mockResolvedValue([]);
    const sqlOf = () => {
      const [strings, ...values] = (prisma.$queryRaw as unknown as { mock: { lastCall: unknown } }).mock.lastCall as [TemplateStringsArray, ...unknown[]];
      return Prisma.sql(strings, ...values);
    };
    for (const [g, text] of [
      ['crop', "COALESCE(c.name, 'Other goods')"],
      ['month', "to_char(s.sale_date, 'YYYY-MM')"],
      ['customer', "COALESCE(cu.name, CASE WHEN s.market THEN 'Market' ELSE 'Walk-in' END)"],
    ] as const) {
      await repo.reportGroups({ farmId: 'f1' }, g);
      expect(sqlOf().sql).toContain(text);
      expect(sqlOf().values).toEqual(['f1']);
    }
    await repo.reportGroups({ farmId: 'f1', cropId: 9n, customerId: 5n, from, to: new Date('2026-08-31') }, 'crop');
    expect(sqlOf().values).toEqual(['f1', 9n, 5n, '2026-08-01', '2026-08-31']);
    await repo.priceGroups('f1');
    expect(sqlOf().sql).toContain('s.quantity_kg > 0 AND s.amount_inr > 0');
    expect(sqlOf().sql).toContain('MIN(s.amount_inr / s.quantity_kg)');
    expect(sqlOf().values).toEqual(['f1']);

    await repo.findCustomer('f1', 5n);
    expect(prisma.customer.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5n, farmId: 'f1' } }));
    await repo.findCustomerByClientId('f1', 'c');
    expect(prisma.customer.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'c' } } }));
    await repo.listCustomers('f1', false);
    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: true } }));
    await repo.listCustomers('f1', true);
    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: undefined } }));
    const since = new Date('2026-12-01');
    await repo.listCustomers('f1', true, since);
    expect(prisma.customer.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', active: undefined, updatedAt: { gt: since } } }));
    await repo.list({ farmId: 'f1', changedSince: since }, 10);
    expect(prisma.sale.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ updatedAt: { gt: since } }) }));
    await repo.createCustomer({ farmId: 'f1', name: 'S' });
    expect(prisma.customer.create).toHaveBeenCalledWith(expect.objectContaining({ data: { farmId: 'f1', name: 'S' } }));
    await repo.updateCustomer(5n, { active: false });
    expect(prisma.customer.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5n }, data: { active: false, version: { increment: 1 } } }));
    await repo.updateCustomer(5n, { active: false }, 2);
    expect(prisma.customer.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 5n, version: 2 } }));
  });
});

describe('sales controllers', () => {
  it('delegate to the service', async () => {
    const s = {
      create: vi.fn(async () => 'c'), list: vi.fn(async () => 'l'), update: vi.fn(async () => 'u'),
      remove: vi.fn(async () => 'd'), report: vi.fn(async () => 'r'), prices: vi.fn(async () => 'p'), listCustomers: vi.fn(async () => 'lc'),
      createCustomer: vi.fn(async () => 'cc'), updateCustomer: vi.fn(async () => 'uc'),
    };
    const svc = s as unknown as SalesService;
    const sales = new SalesController(svc);
    expect(await sales.create(ownerCtx, base)).toBe('c');
    expect(await sales.list(ownerCtx, {})).toBe('l');
    expect(await sales.update(ownerCtx, '1', {})).toBe('u');
    await sales.update(ownerCtx, '1', {}, '2');
    expect(s.update).toHaveBeenLastCalledWith(ownerCtx, '1', {}, 2);
    expect(await sales.remove(ownerCtx, '1')).toBe('d');
    const customers = new CustomersController(svc);
    expect(await customers.list(ownerCtx, { all: true })).toBe('lc');
    expect(s.listCustomers).toHaveBeenCalledWith(ownerCtx, true);
    expect(await customers.create(ownerCtx, { name: 'S' })).toBe('cc');
    expect(await customers.update(ownerCtx, '5', {})).toBe('uc');
    await customers.update(ownerCtx, '5', {}, '"6"');
    expect(s.updateCustomer).toHaveBeenLastCalledWith(ownerCtx, '5', {}, 6);
    expect(await new SalesReportsController(svc).report(ownerCtx, { groupBy: 'month' })).toBe('r');
    expect(await new SalesReportsController(svc).prices(ownerCtx)).toBe('p');
  });
});

describe('sales validation', () => {
  it('accepts a sale and rejects bad input', async () => {
    const ok = await check(CreateSaleDto, { saleDate: '2026-08-03', cropId: 9, quantityKg: 0.88, amountInr: 50, customerId: 5, clientId: 'abcd-1234' });
    expect(ok.errors).toHaveLength(0);
    expect(ok.instance.cropId).toBe('9');
    const bad = await check(CreateSaleDto, { saleDate: 'x', cropId: 'a', quantityKg: 0, amountInr: -1, customerId: 'b', clientId: 'a:b' });
    expect(bad.properties.sort()).toEqual(['amountInr', 'clientId', 'cropId', 'customerId', 'quantityKg', 'saleDate']);
  });

  it('allows null to clear fields on update', async () => {
    expect((await check(UpdateSaleDto, { cropId: null, quantityKg: null, customerId: null, notes: null })).errors).toHaveLength(0);
    expect((await check(UpdateSaleDto, { amountInr: 'x', cropId: 'y', market: 'yes' })).properties.sort()).toEqual(['amountInr', 'cropId', 'market']);
    expect((await check(CreateSaleDto, { saleDate: '2026-08-03', amountInr: 5, market: 1 })).properties).toEqual(['market']);
  });

  it('checks queries and customers', async () => {
    expect((await check(SaleQueryDto, { limit: '20', customerId: '5' })).instance.limit).toBe(20);
    expect((await check(SaleQueryDto, { limit: '0', cropId: 'x', customerId: 'y' })).properties.sort()).toEqual(['cropId', 'customerId', 'limit']);
    expect((await check(SaleReportQueryDto, { groupBy: 'zone' })).properties).toEqual(['groupBy']);
    expect((await check(CreateCustomerDto, { name: 'Ravi', phone: '+91 90000 00002', location: 'Kota' })).errors).toHaveLength(0);
    expect((await check(CreateCustomerDto, { name: '', phone: 'call me' })).properties.sort()).toEqual(['name', 'phone']);
    expect((await check(UpdateCustomerDto, { phone: null, location: null, active: false })).errors).toHaveLength(0);
    expect((await check(UpdateCustomerDto, { active: 'no' })).properties).toEqual(['active']);
  });
});
