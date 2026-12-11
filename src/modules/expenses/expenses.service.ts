import { Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { editor, personLabel } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { ownFarmPhotos } from '../../common/utils/photos';
import { updateOrConflict } from '../../common/http/if-match';
import { replayed } from '../../common/http/replay';
import { decodeCursor, pageOf } from '../../common/utils/query.dto';
import { ExpensesRepository, type ExpenseFilter, type ExpenseRecord } from './expenses.repository';
import type { CreateExpenseDto, ExpenseQueryDto, ExpenseReportQueryDto, UpdateExpenseDto } from './dto/expense.dto';

const DEFAULT_LIST_LIMIT = 50;

/** clientId prefix of rows copied from the farm's expense Google Sheet. */
export const SHEET_PREFIX = 'sheet:expense:';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** API shape of an expense. `fromSheet`: copied from the expense sheet (the daily sync keeps it current until edited here). */
export function toExpenseView(e: ExpenseRecord) {
  return {
    id: e.id,
    spentOn: e.spentOn,
    amountInr: Number(e.amountInr),
    category: e.category,
    notes: e.notes,
    paid: e.paid,
    photos: e.photos.map((p) => ({ url: p.url, source: p.source, caption: p.caption, takenAt: p.takenAt })),
    fromSheet: !!e.clientId?.startsWith(SHEET_PREFIX),
    clientId: e.clientId,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    version: e.version,
    enteredByLabel: personLabel(e.enteredBy) ?? (e.clientId?.startsWith(SHEET_PREFIX) ? 'Expense sheet' : 'Unknown'),
    editedByLabel: personLabel(e.editedBy),
  };
}

/**
 * Rules for farm expenses: Owners and Managers record what the farm spends
 * (with a photo of the bill), fix mistakes, and see totals. Nobody else
 * sees them (the controller asks for `sales:write` and members only).
 */
@Injectable()
export class ExpensesService {
  constructor(private readonly repo: ExpensesRepository) {}

  /** Record an expense. Safe to retry: a known clientId returns the saved one. */
  async create(ctx: FarmContext, dto: CreateExpenseDto) {
    const photos = ownFarmPhotos(ctx.farmId, dto.photos);
    if (dto.clientId) {
      const existing = await this.repo.findByClientId(ctx.farmId, dto.clientId);
      if (existing) return replayed(toExpenseView(existing));
    }
    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        spentOn: new Date(dto.spentOn),
        amountInr: dto.amountInr,
        category: dto.category,
        notes: dto.notes?.trim() || undefined,
        paid: dto.paid,
        clientId: dto.clientId,
        createdBy: editor(ctx.principal),
        photos,
      });
      return toExpenseView(created);
    } catch (e) {
      // Two copies of the same offline entry arrived at once: keep the first.
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(toExpenseView(again));
      }
      throw e;
    }
  }

  /** Expenses, newest first. */
  async list(ctx: FarmContext, q: ExpenseQueryDto) {
    const limit = q.limit ?? DEFAULT_LIST_LIMIT;
    const after = q.paged && q.cursor ? decodeCursor(q.cursor) : undefined;
    const rows = await this.repo.list(this.filter(ctx, q), q.paged ? limit + 1 : limit, after);
    return pageOf(rows, limit, q.paged, toExpenseView, (e) => ({ date: e.spentOn, id: e.id }));
  }

  /** Up to `limit` expenses as a plain list (the owner phone's records copy); `changedSince` keeps only changes. */
  async recent(ctx: FarmContext, limit: number, changedSince?: Date) {
    return (await this.repo.list({ ...this.filter(ctx, {}), changedSince }, limit)).map(toExpenseView);
  }

  /** Fix a mistake; photos sent are added after the bill's own. */
  async update(ctx: FarmContext, id: string, dto: UpdateExpenseDto, expected?: number) {
    const photos = ownFarmPhotos(ctx.farmId, dto.photos);
    const row = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!row) throw new NotFoundException('Expense not found');
    const updated = await updateOrConflict(expected, () =>
      this.repo.update(
        ctx.farmId,
        row.id,
        {
          spentOn: dto.spentOn ? new Date(dto.spentOn) : undefined,
          amountInr: dto.amountInr,
          category: dto.category,
          notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
          paid: dto.paid,
          updatedBy: editor(ctx.principal),
          photos,
        },
        row._count.photos,
        expected,
      ),
    );
    return toExpenseView(updated);
  }

  async remove(ctx: FarmContext, id: string) {
    const row = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!row) throw new NotFoundException('Expense not found');
    await this.repo.delete(ctx.farmId, row.id);
  }

  /** Rupees spent (and still to pay) by category or month. */
  async report(ctx: FarmContext, q: ExpenseReportQueryDto) {
    const rows = await this.repo.reportGroups(this.filter(ctx, q), q.groupBy);
    let amount = 0;
    let unpaid = 0;
    let count = 0;
    const groups = rows.map((r) => {
      const g = { key: r.key, label: r.label, amountInr: round2(Number(r.amountInr)), unpaidInr: round2(Number(r.unpaidInr)), count: Number(r.count) };
      amount += g.amountInr;
      unpaid += g.unpaidInr;
      count += g.count;
      return g;
    });
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { amountInr: round2(amount), unpaidInr: round2(unpaid), count },
      groups: groups.sort((x, y) => y.amountInr - x.amountInr || x.label.localeCompare(y.label)),
    };
  }

  private filter(ctx: FarmContext, q: { from?: string; to?: string; category?: string }): ExpenseFilter {
    return {
      farmId: ctx.farmId,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
      category: q.category,
    };
  }
}
