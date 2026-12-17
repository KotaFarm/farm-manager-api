import { describe, expect, it, vi, type Mock } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, PhotoSource } from '@prisma/client';
import { ExpensesService, SHEET_PREFIX, categoryLabel, toExpenseView } from '../../../src/modules/expenses/expenses.service';
import type { NotificationsService } from '../../../src/modules/notifications/notifications.service';
import { ExpensesRepository, type ExpenseRecord } from '../../../src/modules/expenses/expenses.repository';
import { ExpenseReportsController, ExpensesController } from '../../../src/modules/expenses/expenses.controller';
import {
  CreateExpenseDto,
  ExpenseExportQueryDto,
  ExpenseQueryDto,
  ExpenseReportQueryDto,
  ExpenseUploadDto,
  UpdateExpenseDto,
} from '../../../src/modules/expenses/dto/expense.dto';
import { EXPENSE_CATEGORIES } from '../../../src/modules/expenses/expense-categories';
import { MEMBERS_ONLY_KEY, PERMISSIONS_KEY } from '../../../src/common/decorators/can.decorator';
import type { FarmContext } from '../../../src/common/auth/principal';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import { decodeCursor } from '../../../src/common/utils/query.dto';
import { EXPORT_PAGE } from '../../../src/common/utils/report-sql';
import type { UploadsService } from '../../../src/modules/uploads/uploads.service';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const ctx: FarmContext = { farmId: 'f1', role: 'manager', permissions: ['sales:write'], principal: { kind: 'member', userId: 'u1', email: 'm@x.y' } };
const PHOTO = 'https://p.supabase.co/storage/v1/object/public/farm-photos/f1/activities/2026-12/bill.jpg';

function expense(over: Partial<ExpenseRecord> = {}): ExpenseRecord {
  return {
    id: 3n,
    farmId: 'f1',
    spentOn: new Date('2026-12-04T00:00:00Z'),
    amountInr: '2371' as never,
    category: 'tools',
    notes: 'crates for fruits',
    paid: true,
    clientId: 'client-12345',
    createdBy: 'u1',
    updatedBy: null,
    createdAt: new Date('2026-12-04T10:00:00Z'),
    updatedAt: new Date('2026-12-04T10:00:00Z'),
    version: 1,
    enteredBy: { fullName: 'Ajay', email: 'a@x.y' },
    editedBy: null,
    photos: [{ url: PHOTO, source: PhotoSource.SUPABASE, caption: null, takenAt: null }],
    ...over,
  } as ExpenseRecord;
}

function setup() {
  vi.stubEnv('SUPABASE_URL', 'https://p.supabase.co');
  const repo = {
    create: vi.fn(async () => expense()),
    findByClientId: vi.fn(async (): Promise<ExpenseRecord | null> => null),
    findById: vi.fn(async (): Promise<{ id: bigint; amountInr: unknown; category: string; notes: string | null; paid: boolean; _count: { photos: number } } | null> => (
      { id: 3n, amountInr: '2371' as never, category: 'tools', notes: 'crates', paid: true, _count: { photos: 1 } }
    )),
    update: vi.fn(async () => expense({ version: 2 })),
    delete: vi.fn(async () => []),
    list: vi.fn(async (): Promise<ExpenseRecord[]> => [expense()]),
    reportGroups: vi.fn(async (): Promise<{ key: string; label: string; amountInr: number; unpaidInr: number; count: number }[]> => []),
    exportPage: vi.fn(async (): Promise<ExpenseRecord[]> => []),
  };
  const notifications = { expenseChanged: vi.fn() };
  return { repo, notifications, svc: new ExpensesService(repo as unknown as ExpensesRepository, notifications as unknown as NotificationsService) };
}

const body = { spentOn: '2026-12-04', amountInr: 2371, category: 'tools' as const, notes: '  crates  ', photos: [{ url: PHOTO }], clientId: 'client-12345' };

describe('ExpensesService.create', () => {
  it('saves an expense with its bill, crediting the member', async () => {
    const { svc, repo } = setup();
    const out = await svc.create(ctx, body);
    expect(repo.create).toHaveBeenCalledWith({
      farmId: 'f1', spentOn: new Date('2026-12-04'), amountInr: 2371, category: 'tools', notes: 'crates', paid: undefined,
      clientId: 'client-12345', createdBy: 'u1',
      photos: [expect.objectContaining({ url: PHOTO, source: PhotoSource.SUPABASE })],
    });
    expect(out).toMatchObject({ id: 3n, amountInr: 2371, category: 'tools', paid: true, fromSheet: false, enteredByLabel: 'Ajay' });
  });

  it('takes no clientId or notes, and marks still-to-pay', async () => {
    const { svc, repo } = setup();
    await svc.create(ctx, { spentOn: '2026-12-04', amountInr: 600, category: 'labour', paid: false });
    expect(repo.findByClientId).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ notes: undefined, paid: false, photos: [] }));
  });

  it('refuses a bill that is not in our storage for this farm', async () => {
    const { svc, repo } = setup();
    await expect(svc.create(ctx, { ...body, photos: [{ url: 'https://evil.example/x.jpg' }] })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('returns the saved expense on a retry, and keeps the first of two simultaneous copies', async () => {
    const { svc, repo } = setup();
    repo.findByClientId.mockResolvedValueOnce(expense());
    expect(await svc.create(ctx, body)).toMatchObject({ id: 3n });
    expect(repo.create).not.toHaveBeenCalled();

    const race = setup();
    race.repo.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    race.repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(expense());
    expect(await race.svc.create(ctx, body)).toMatchObject({ id: 3n });
  });

  it('rethrows other failures (and a duplicate it cannot find, or without a clientId)', async () => {
    const boom = setup();
    boom.repo.create.mockRejectedValueOnce(new Error('db down'));
    await expect(boom.svc.create(ctx, body)).rejects.toThrow('db down');

    const dup = () => new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
    const lost = setup();
    lost.repo.create.mockRejectedValueOnce(dup());
    await expect(lost.svc.create(ctx, body)).rejects.toThrow('dup');
    const noId = setup();
    noId.repo.create.mockRejectedValueOnce(dup());
    await expect(noId.svc.create(ctx, { ...body, clientId: undefined })).rejects.toThrow('dup');
  });
});

describe('ExpensesService reads, fixes and totals', () => {
  it('lists newest first with filters and a default limit; pages when asked; a plain copy for records', async () => {
    const { svc, repo } = setup();
    await svc.list(ctx, { from: '2026-12-01', to: '2026-12-31', category: 'fuel' });
    expect(repo.list).toHaveBeenCalledWith(
      { farmId: 'f1', from: new Date('2026-12-01'), to: new Date('2026-12-31'), category: 'fuel' }, 50, undefined,
    );
    repo.list.mockResolvedValueOnce([expense({ id: 9n }), expense({ id: 8n })]);
    const page = (await svc.list(ctx, { paged: true, limit: 1 })) as { data: unknown[]; nextCursor: string };
    expect(page.data).toHaveLength(1);
    expect(decodeCursor(page.nextCursor)).toEqual({ date: new Date('2026-12-04'), id: 9n });
    await svc.list(ctx, { paged: true, limit: 5, cursor: page.nextCursor });
    expect(repo.list).toHaveBeenLastCalledWith(expect.anything(), 6, { date: new Date('2026-12-04'), id: 9n });

    const since = new Date('2026-12-01');
    expect(await svc.recent(ctx, 2000, since)).toHaveLength(1);
    expect(repo.list).toHaveBeenLastCalledWith({ farmId: 'f1', from: undefined, to: undefined, category: undefined, changedSince: since }, 2000);
  });

  it('fixes an expense: null clears the note, new bills go after the old, the editor is recorded', async () => {
    const { svc, repo } = setup();
    expect(await svc.update(ctx, '3', { amountInr: 2400, notes: null, spentOn: '2026-12-05', paid: false, photos: [{ url: PHOTO }] }, 1)).toMatchObject({ version: 2 });
    expect(repo.update).toHaveBeenCalledWith('f1', 3n, {
      spentOn: new Date('2026-12-05'), amountInr: 2400, category: undefined, notes: null, paid: false, updatedBy: 'u1',
      photos: [expect.objectContaining({ url: PHOTO })],
    }, 1, 1);
    await svc.update(ctx, '3', { notes: '  x ' });
    expect(repo.update).toHaveBeenLastCalledWith('f1', 3n, expect.objectContaining({ notes: 'x', spentOn: undefined, photos: [] }), 1, undefined);
    await svc.update(ctx, '3', { category: 'fuel' });
    expect(repo.update).toHaveBeenLastCalledWith('f1', 3n, expect.objectContaining({ notes: undefined, category: 'fuel' }), 1, undefined);
  });

  it('refuses a stale edit (409) and a missing expense (404)', async () => {
    const stale = setup();
    stale.repo.update.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('gone', { code: 'P2025', clientVersion: 'x' }));
    await expect(stale.svc.update(ctx, '3', { amountInr: 1 }, 4)).rejects.toBeInstanceOf(ConflictException);
    const missing = setup();
    missing.repo.findById.mockResolvedValue(null);
    await expect(missing.svc.update(ctx, '3', {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(missing.svc.remove(ctx, '3')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes an expense of this farm', async () => {
    const { svc, repo } = setup();
    await svc.remove(ctx, '3');
    expect(repo.delete).toHaveBeenCalledWith('f1', 3n);
  });

  it('tells the other Owners and Managers about every add, fix and delete, never a retry', async () => {
    const added = setup();
    await added.svc.create(ctx, body);
    expect(added.notifications.expenseChanged).toHaveBeenCalledWith(ctx, expect.objectContaining({ id: 3n, amountInr: 2371 }), 'added', categoryLabel);

    const retry = setup();
    retry.repo.findByClientId.mockResolvedValueOnce(expense());
    await retry.svc.create(ctx, body);
    expect(retry.notifications.expenseChanged).not.toHaveBeenCalled();

    const fixed = setup();
    await fixed.svc.update(ctx, '3', { amountInr: 2400 });
    expect(fixed.notifications.expenseChanged).toHaveBeenCalledWith(ctx, expect.objectContaining({ version: 2 }), 'changed', categoryLabel);

    const gone = setup();
    await gone.svc.remove(ctx, '3');
    expect(gone.notifications.expenseChanged).toHaveBeenCalledWith(
      ctx,
      { id: 3n, amountInr: 2371, category: 'tools', notes: 'crates', paid: true, enteredByLabel: '', editedByLabel: null },
      'deleted',
      categoryLabel,
    );
  });

  it('downloads every expense as CSV, a page at a time, oldest first', async () => {
    const { svc, repo } = setup();
    const full = Array.from({ length: EXPORT_PAGE }, (_, i) => expense({ id: BigInt(i + 1) }));
    repo.exportPage.mockResolvedValueOnce(full).mockResolvedValueOnce([
      expense({ id: 9000n, category: 'labour', paid: false, notes: '=SUM(A1)', clientId: `${SHEET_PREFIX}4`, enteredBy: null, editedBy: { fullName: 'Gagan', email: 'g@x.y' }, photos: [] }),
    ]);
    const csv = await svc.exportCsv(ctx, { from: '2026-12-01', category: 'labour' });
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Date,Category,Amount (INR),Paid,Notes,Entered by,Edited by,From expense sheet,Bills,Id');
    expect(lines[1]).toBe(`2026-12-04,Tools,2371,yes,crates for fruits,Ajay,,no,${PHOTO},1`);
    expect(lines.at(-1)).toBe("2026-12-04,Labour,2371,no,'=SUM(A1),Expense sheet,Gagan,yes,,9000");
    expect(lines).toHaveLength(EXPORT_PAGE + 2);
    expect(repo.exportPage).toHaveBeenNthCalledWith(1, { farmId: 'f1', from: new Date('2026-12-01'), to: undefined, category: 'labour' }, EXPORT_PAGE, undefined);
    expect(repo.exportPage).toHaveBeenNthCalledWith(2, expect.anything(), EXPORT_PAGE, BigInt(EXPORT_PAGE));
  });

  it('names categories in English, unknown keys as they are', () => {
    expect(categoryLabel('seeds')).toBe('Seeds/plants');
    expect(categoryLabel('mystery')).toBe('mystery');
  });

  it('totals rupees and what is still to pay, biggest first (ties by name)', async () => {
    const { svc, repo } = setup();
    repo.reportGroups.mockResolvedValueOnce([
      { key: 'category:fuel', label: 'fuel', amountInr: 336.004, unpaidInr: 0, count: 1 },
      { key: 'category:labour', label: 'labour', amountInr: 1200, unpaidInr: 600, count: 2 },
      { key: 'category:building', label: 'building', amountInr: 336.004, unpaidInr: 0, count: 1 },
    ]);
    const out = await svc.report(ctx, { groupBy: 'category', from: '2026-12-01' });
    expect(out).toEqual({
      groupBy: 'category', from: '2026-12-01', to: null,
      totals: { amountInr: 1872, unpaidInr: 600, count: 4 },
      groups: [
        { key: 'category:labour', label: 'labour', amountInr: 1200, unpaidInr: 600, count: 2 },
        { key: 'category:building', label: 'building', amountInr: 336, unpaidInr: 0, count: 1 },
        { key: 'category:fuel', label: 'fuel', amountInr: 336, unpaidInr: 0, count: 1 },
      ],
    });
  });

  it('a report over all time says so', async () => {
    const { svc } = setup();
    expect(await svc.report(ctx, { groupBy: 'month', to: '2026-12-31' })).toMatchObject({ from: null, to: '2026-12-31', totals: { amountInr: 0, unpaidInr: 0, count: 0 } });
  });

  it('shows rows from the expense sheet as such', () => {
    const row = toExpenseView(expense({ clientId: `${SHEET_PREFIX}12`, enteredBy: null, createdBy: null }));
    expect(row).toMatchObject({ fromSheet: true, enteredByLabel: 'Expense sheet' });
    expect(toExpenseView(expense({ clientId: null, enteredBy: null }))).toMatchObject({ fromSheet: false, enteredByLabel: 'Unknown' });
  });

  it('marks PDF invoices so the app opens them instead of drawing an image', () => {
    const pdf = { url: 'https://x/storage/v1/object/public/farm-photos/f1/expenses/2026-12/a.PDF', source: PhotoSource.SUPABASE, caption: 'Invoice 1142.pdf', takenAt: null };
    const view = toExpenseView(expense({ photos: [pdf, { ...pdf, url: 'https://x/f1/expenses/2026-12/b.jpg', caption: null }] }));
    expect(view.photos.map((p) => p.pdf)).toEqual([true, false]);
    expect(view.photos[0].caption).toBe('Invoice 1142.pdf');
  });
});

describe('ExpensesRepository', () => {
  it('scopes every query to the farm and keeps photos in order', async () => {
    const prisma = mockPrisma();
    const repo = new ExpensesRepository(prisma as unknown as PrismaService);
    const photo = { url: PHOTO, source: PhotoSource.SUPABASE };
    await repo.create({ farmId: 'f1', spentOn: new Date('2026-12-04'), amountInr: 10, category: 'fuel', photos: [photo] });
    expect(prisma.expense.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ farmId: 'f1', photos: { create: [expect.objectContaining({ farmId: 'f1', url: PHOTO, sortOrder: 0 })] } }),
    }));
    await repo.findByClientId('f1', 'c1');
    expect(prisma.expense.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId_clientId: { farmId: 'f1', clientId: 'c1' } } }));
    await repo.findById('f1', 3n);
    expect(prisma.expense.findFirst).toHaveBeenCalledWith({ where: { id: 3n, farmId: 'f1' }, select: { id: true, amountInr: true, category: true, notes: true, paid: true, _count: { select: { photos: true } } } });

    await repo.update('f1', 3n, { amountInr: 5, photos: [photo] }, 2, 7);
    expect(prisma.expense.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 3n, version: 7 },
      data: expect.objectContaining({ amountInr: 5, version: { increment: 1 }, photos: { create: [expect.objectContaining({ farmId: 'f1', sortOrder: 2 })] } }),
    }));
    await repo.update('f1', 3n, { amountInr: 5 }, 0);
    expect(prisma.expense.update).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 3n }, data: { amountInr: 5, version: { increment: 1 } } }));

    await repo.delete('f1', 3n);
    expect(prisma.expense.delete).toHaveBeenCalledWith({ where: { id: 3n } });
    expect(prisma.deletion.create).toHaveBeenCalledWith({ data: { farmId: 'f1', kind: 'expense', recordId: 3n } });
    expect(prisma.$transaction).toHaveBeenCalled();

    const since = new Date('2026-12-01');
    await repo.list({ farmId: 'f1', from: since, category: 'fuel', changedSince: since }, 10, { date: since, id: 4n });
    expect(prisma.expense.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ farmId: 'f1', category: 'fuel', spentOn: { gte: since, lte: undefined }, updatedAt: { gt: since }, OR: expect.any(Array) }),
      orderBy: [{ spentOn: 'desc' }, { id: 'desc' }],
      take: 10,
    }));
    await repo.list({ farmId: 'f1' }, 10);
    expect(prisma.expense.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', category: undefined, spentOn: undefined, updatedAt: undefined },
    }));
  });

  it('walks an export oldest first, after the last id', async () => {
    const prisma = mockPrisma();
    const repo = new ExpensesRepository(prisma as unknown as PrismaService);
    const from = new Date('2026-12-01');
    await repo.exportPage({ farmId: 'f1', from, category: 'fuel' }, 2000, 7n);
    expect(prisma.expense.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { farmId: 'f1', category: 'fuel', spentOn: { gte: from, lte: undefined } },
      orderBy: [{ spentOn: 'asc' }, { id: 'asc' }],
      take: 2000,
      cursor: { id: 7n },
      skip: 1,
    }));
    await repo.exportPage({ farmId: 'f1' }, 2000);
    expect(prisma.expense.findMany).toHaveBeenLastCalledWith(expect.not.objectContaining({ cursor: expect.anything() }));
    expect(prisma.expense.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', category: undefined, spentOn: undefined } }));
  });

  it('adds up in the database with fixed SQL per grouping', async () => {
    const prisma = mockPrisma();
    const repo = new ExpensesRepository(prisma as unknown as PrismaService);
    await repo.reportGroups({ farmId: 'f1', category: 'fuel', from: new Date('2026-12-01'), to: new Date('2026-12-31') }, 'month');
    const [strings, ...values] = (prisma.$queryRaw as unknown as Mock).mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    expect(strings.join('?')).toContain('FROM expenses e');
    const sql = (values[2] as Prisma.Sql).sql;
    expect(sql).toContain('e.farm_id =');
    expect(sql).toContain('e.category =');
    expect(sql).toContain('e.spent_on >=');
    expect(sql).toContain('e.spent_on <=');
    await repo.reportGroups({ farmId: 'f1' }, 'category');
    const again = (prisma.$queryRaw as unknown as Mock).mock.calls[1] as [TemplateStringsArray, ...unknown[]];
    expect((again[1] as Prisma.Sql).sql).toContain('category:');
  });
});

describe('expenses controllers', () => {
  it('are for Owners and Managers only (sales:write, members), reading included', () => {
    for (const c of [ExpensesController, ExpenseReportsController]) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, c)).toEqual(['sales:write']);
      expect(Reflect.getMetadata(MEMBERS_ONLY_KEY, c)).toBe(true);
    }
  });

  it('delegate to the service', async () => {
    const svc = { create: vi.fn(), list: vi.fn(), update: vi.fn(), remove: vi.fn(), report: vi.fn(), exportCsv: vi.fn() };
    const uploads = { createExpenseUpload: vi.fn(async () => 'signed') };
    const c = new ExpensesController(svc as unknown as ExpensesService, uploads as unknown as UploadsService);
    expect(await c.upload(ctx, { contentType: 'application/pdf' })).toBe('signed');
    expect(uploads.createExpenseUpload).toHaveBeenCalledWith('f1', 'application/pdf');
    await c.create(ctx, body);
    expect(svc.create).toHaveBeenCalledWith(ctx, body);
    await c.list(ctx, {});
    expect(svc.list).toHaveBeenCalledWith(ctx, {});
    await c.update(ctx, '3', { amountInr: 1 }, '"4"');
    expect(svc.update).toHaveBeenCalledWith(ctx, '3', { amountInr: 1 }, 4);
    await c.remove(ctx, '3');
    expect(svc.remove).toHaveBeenCalledWith(ctx, '3');
    await c.export(ctx, { to: '2026-12-31' });
    expect(svc.exportCsv).toHaveBeenCalledWith(ctx, { to: '2026-12-31' });
    await new ExpenseReportsController(svc as unknown as ExpensesService).report(ctx, { groupBy: 'month' });
    expect(svc.report).toHaveBeenCalledWith(ctx, { groupBy: 'month' });
  });
});

describe('expense validation', () => {
  it('accepts an expense and rejects bad input', async () => {
    expect((await check(CreateExpenseDto, body)).errors).toHaveLength(0);
    expect((await check(CreateExpenseDto, { ...body, amountInr: 0 })).errors).toHaveLength(1);
    expect((await check(CreateExpenseDto, { ...body, category: 'party' })).errors).toHaveLength(1);
    expect((await check(CreateExpenseDto, { ...body, spentOn: 'today' })).errors).toHaveLength(1);
    expect((await check(CreateExpenseDto, { ...body, clientId: 'x' })).errors).toHaveLength(1);
    expect(EXPENSE_CATEGORIES.slice(0, 8)).toEqual(['labour', 'seeds', 'fuel', 'repair', 'tools', 'salary', 'building', 'other']);
  });

  it('lets a fix send only what changes, null clearing the note', async () => {
    expect((await check(UpdateExpenseDto, { notes: null })).errors).toHaveLength(0);
    expect((await check(UpdateExpenseDto, { paid: 'yes' })).errors).toHaveLength(1);
    expect((await check(ExpenseQueryDto, { category: 'fuel', paged: 'true' })).errors).toHaveLength(0);
    expect((await check(ExpenseReportQueryDto, { groupBy: 'crop' })).errors).toHaveLength(1);
    expect((await check(ExpenseExportQueryDto, { from: '2026-12-01', category: 'fuel' })).errors).toHaveLength(0);
    expect((await check(ExpenseUploadDto, { contentType: 'application/pdf' })).errors).toHaveLength(0);
    expect((await check(ExpenseUploadDto, { contentType: 'image/jpeg' })).errors).toHaveLength(0);
    expect((await check(ExpenseUploadDto, { contentType: 'text/html' })).errors).toHaveLength(1);
    expect((await check(ExpenseExportQueryDto, { category: 'party' })).errors).toHaveLength(1);
  });
});
