import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { versionedWhere } from '../../common/http/if-match';
import { PERSON } from '../../common/utils/audit';
import { noteDeletion } from '../../common/utils/deletions';
import { photoColumns, type PhotoRow } from '../../common/utils/photos';
import { afterCursor, type PageCursor } from '../../common/utils/query.dto';
import { sqlDay } from '../../common/utils/report-sql';
import type { ExpenseGroup } from './dto/expense.dto';

/** Everything an expense is shown with. */
export const EXPENSE_INCLUDE = {
  enteredBy: PERSON,
  editedBy: PERSON,
  photos: { orderBy: { sortOrder: 'asc' }, select: { url: true, source: true, caption: true, takenAt: true } },
} satisfies Prisma.ExpenseInclude;

export type ExpenseRecord = Prisma.ExpenseGetPayload<{ include: typeof EXPENSE_INCLUDE }>;

export interface CreateExpenseInput {
  farmId: string;
  spentOn: Date;
  amountInr: number;
  category: string;
  notes?: string;
  paid?: boolean;
  clientId?: string;
  createdBy?: string;
  photos: PhotoRow[];
}

export interface UpdateExpenseInput {
  spentOn?: Date;
  amountInr?: number;
  category?: string;
  notes?: string | null;
  paid?: boolean;
  updatedBy?: string;
  /** Added after the `after` photos the expense already has. */
  photos?: PhotoRow[];
}

export interface ExpenseFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  category?: string;
  /** Only rows saved or changed after this (the phone's "what changed since"). */
  changedSince?: Date;
}

/** SQL key and label per report grouping (fixed fragments, never user text). */
const GROUP_SQL: Record<ExpenseGroup, { key: Prisma.Sql; label: Prisma.Sql }> = {
  category: { key: Prisma.sql`'category:' || e.category`, label: Prisma.sql`e.category` },
  month: { key: Prisma.sql`'month:' || to_char(e.spent_on, 'YYYY-MM')`, label: Prisma.sql`to_char(e.spent_on, 'YYYY-MM')` },
};

/** Data access for expenses. No rules here. */
@Injectable()
export class ExpensesRepository {
  constructor(private readonly prisma: PrismaService) {}

  create({ photos, ...data }: CreateExpenseInput) {
    return this.prisma.expense.create({
      data: { ...data, photos: { create: photos.map((p, i) => ({ farmId: data.farmId, ...photoColumns(p, i) })) } },
      include: EXPENSE_INCLUDE,
    });
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.expense.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: EXPENSE_INCLUDE });
  }

  /** With how many photos it has, so photos added later go after them. */
  findById(farmId: string, id: bigint) {
    return this.prisma.expense.findFirst({ where: { id, farmId }, select: { id: true, amountInr: true, category: true, notes: true, paid: true, _count: { select: { photos: true } } } });
  }

  /** `expected`: apply only if the row still has this version (else Prisma's P2025). */
  update(farmId: string, id: bigint, { photos, ...data }: UpdateExpenseInput, after: number, expected?: number) {
    return this.prisma.expense.update({
      where: versionedWhere(id, expected),
      data: {
        ...data,
        version: { increment: 1 },
        ...(photos?.length ? { photos: { create: photos.map((p, i) => ({ farmId, ...photoColumns(p, after + i) })) } } : {}),
      },
      include: EXPENSE_INCLUDE,
    });
  }

  delete(farmId: string, id: bigint) {
    return this.prisma.$transaction([
      this.prisma.expense.delete({ where: { id } }),
      ...noteDeletion(this.prisma, farmId, 'expense', id),
    ]);
  }

  /** Newest first; `after` continues a page (keyset on date, id). */
  list(filter: ExpenseFilter, take: number, after?: PageCursor) {
    return this.prisma.expense.findMany({
      where: {
        farmId: filter.farmId,
        category: filter.category,
        spentOn: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
        updatedAt: filter.changedSince ? { gt: filter.changedSince } : undefined,
        ...afterCursor('spentOn', after),
      },
      orderBy: [{ spentOn: 'desc' }, { id: 'desc' }],
      take,
      include: EXPENSE_INCLUDE,
    });
  }

  /** One page of an export, oldest first (`forEachPage` walks them all). */
  exportPage(filter: ExpenseFilter, take: number, afterId?: bigint) {
    return this.prisma.expense.findMany({
      where: {
        farmId: filter.farmId,
        category: filter.category,
        spentOn: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
      },
      orderBy: [{ spentOn: 'asc' }, { id: 'asc' }],
      take,
      ...(afterId === undefined ? {} : { cursor: { id: afterId }, skip: 1 }),
      include: EXPENSE_INCLUDE,
    });
  }

  /**
   * Rupees (all, and still to pay) and counts per group, added up by the
   * database. Keys: `category:<key>`, `month:YYYY-MM`.
   */
  reportGroups(filter: ExpenseFilter, groupBy: ExpenseGroup) {
    const g = GROUP_SQL[groupBy];
    const where = [Prisma.sql`e.farm_id = ${filter.farmId}::uuid`];
    if (filter.category !== undefined) where.push(Prisma.sql`e.category = ${filter.category}`);
    if (filter.from) where.push(Prisma.sql`e.spent_on >= ${sqlDay(filter.from)}::date`);
    if (filter.to) where.push(Prisma.sql`e.spent_on <= ${sqlDay(filter.to)}::date`);
    return this.prisma.$queryRaw<{ key: string; label: string; amountInr: number; unpaidInr: number; count: number }[]>`
      SELECT ${g.key} AS key, ${g.label} AS label,
             SUM(e.amount_inr)::float8 AS "amountInr",
             COALESCE(SUM(e.amount_inr) FILTER (WHERE NOT e.paid), 0)::float8 AS "unpaidInr",
             COUNT(*)::int AS count
      FROM expenses e
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY 1, 2`;
  }
}
