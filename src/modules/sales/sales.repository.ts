import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { versionedWhere } from '../../common/http/if-match';
import { PERSON } from '../../common/utils/audit';
import { afterCursor, type PageCursor } from '../../common/utils/query.dto';
import { sqlDay } from '../../common/utils/report-sql';
import type { SaleGroup } from './dto/sale.dto';
import type { PriceGroupRow } from './sale-prices.logic';
import { noteDeletion } from '../../common/utils/deletions';

/** Everything a sale is shown with. */
export const SALE_INCLUDE = {
  crop: { select: { id: true, name: true, localName: true } },
  customer: { select: { id: true, name: true } },
  enteredBy: PERSON,
  editedBy: PERSON,
} satisfies Prisma.SaleInclude;

export type SaleRecord = Prisma.SaleGetPayload<{ include: typeof SALE_INCLUDE }>;

export interface CreateSaleInput {
  farmId: string;
  saleDate: Date;
  cropId?: bigint;
  quantityKg?: number;
  amountInr: number;
  customerId?: bigint;
  market?: boolean;
  notes?: string;
  clientId?: string;
  createdBy?: string;
}

export interface UpdateSaleInput {
  saleDate?: Date;
  cropId?: bigint | null;
  quantityKg?: number | null;
  amountInr?: number;
  customerId?: bigint | null;
  market?: boolean;
  notes?: string | null;
  updatedBy?: string;
}

export interface SaleFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  customerId?: bigint;
  /** Only rows saved or changed after this (the phone's "what changed since"). */
  changedSince?: Date;
}

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  location: true,
  active: true,
  createdAt: true,
  updatedAt: true,
  version: true,
  enteredBy: PERSON,
  editedBy: PERSON,
} as const;

export type CustomerRecord = Prisma.CustomerGetPayload<{ select: typeof CUSTOMER_SELECT }>;

/** SQL key and label per report grouping (fixed fragments, never user text). */
const SALE_GROUP_SQL: Record<SaleGroup, { key: Prisma.Sql; label: Prisma.Sql }> = {
  crop: { key: Prisma.sql`'crop:' || COALESCE(c.id::text, 'none')`, label: Prisma.sql`COALESCE(c.name, 'Other goods')` },
  month: { key: Prisma.sql`'month:' || to_char(s.sale_date, 'YYYY-MM')`, label: Prisma.sql`to_char(s.sale_date, 'YYYY-MM')` },
  customer: {
    key: Prisma.sql`'customer:' || COALESCE(cu.id::text, CASE WHEN s.market THEN 'market' ELSE 'none' END)`,
    label: Prisma.sql`COALESCE(cu.name, CASE WHEN s.market THEN 'Market' ELSE 'Walk-in' END)`,
  },
};

/** Data access for sales and customers. No rules here. */
@Injectable()
export class SalesRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreateSaleInput) {
    return this.prisma.sale.create({ data, include: SALE_INCLUDE });
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.sale.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: SALE_INCLUDE });
  }

  findById(farmId: string, id: bigint) {
    return this.prisma.sale.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  /** The crop, if it belongs to this farm. */
  findCrop(farmId: string, id: bigint) {
    return this.prisma.crop.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  /** `expected`: apply only if the row still has this version (else Prisma's P2025). */
  update(id: bigint, data: UpdateSaleInput, expected?: number) {
    return this.prisma.sale.update({
      where: versionedWhere(id, expected),
      data: { ...data, version: { increment: 1 } },
      include: SALE_INCLUDE,
    });
  }

  delete(farmId: string, id: bigint) {
    return this.prisma.$transaction([
      this.prisma.sale.delete({ where: { id } }),
      ...noteDeletion(this.prisma, farmId, 'sale', id),
    ]);
  }

  /** Newest first; `after` continues a page (keyset on date, id). */
  list(filter: SaleFilter, take: number, after?: PageCursor) {
    return this.prisma.sale.findMany({
      where: {
        farmId: filter.farmId,
        cropId: filter.cropId,
        customerId: filter.customerId,
        saleDate: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
        updatedAt: filter.changedSince ? { gt: filter.changedSince } : undefined,
        ...afterCursor('saleDate', after),
      },
      orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
      take,
      include: SALE_INCLUDE,
    });
  }

  /**
   * Rupees, kilograms and counts per group, added up by the database. Keys
   * and labels as the report always used: `crop:<id>` (`crop:none` "Other
   * goods"), `month:YYYY-MM`, `customer:<id>` (`customer:none` "Walk-in",
   * `customer:market` "Market").
   */
  reportGroups(filter: SaleFilter, groupBy: SaleGroup) {
    const g = SALE_GROUP_SQL[groupBy];
    const where = [Prisma.sql`s.farm_id = ${filter.farmId}::uuid`];
    if (filter.cropId !== undefined) where.push(Prisma.sql`s.crop_id = ${filter.cropId}`);
    if (filter.customerId !== undefined) where.push(Prisma.sql`s.customer_id = ${filter.customerId}`);
    if (filter.from) where.push(Prisma.sql`s.sale_date >= ${sqlDay(filter.from)}::date`);
    if (filter.to) where.push(Prisma.sql`s.sale_date <= ${sqlDay(filter.to)}::date`);
    return this.prisma.$queryRaw<{ key: string; label: string; amountInr: number; quantityKg: number; count: number }[]>`
      SELECT ${g.key} AS key, ${g.label} AS label,
             SUM(s.amount_inr)::float8 AS "amountInr",
             COALESCE(SUM(s.quantity_kg), 0)::float8 AS "quantityKg",
             COUNT(*)::int AS count
      FROM sales s
      LEFT JOIN crops c ON c.id = s.crop_id
      LEFT JOIN customers cu ON cu.id = s.customer_id
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY 1, 2`;
  }

  /**
   * Rupees, kilograms and counts per crop, year and calendar month, with the
   * lowest and highest price per kg of one sale, added up by the database
   * (`toSalePrices` turns them into each crop's price by month). Only sales
   * of a crop with both kilograms and rupees: one without kilograms has no
   * price per kg.
   */
  priceGroups(farmId: string) {
    return this.prisma.$queryRaw<PriceGroupRow[]>`
      SELECT c.id::text AS "cropId", c.name AS name, c.local_name AS "localName",
             EXTRACT(YEAR FROM s.sale_date)::int AS year,
             EXTRACT(MONTH FROM s.sale_date)::int AS month,
             SUM(s.amount_inr)::float8 AS "amountInr",
             SUM(s.quantity_kg)::float8 AS kg,
             COUNT(*)::int AS count,
             MIN(s.amount_inr / s.quantity_kg)::float8 AS low,
             MAX(s.amount_inr / s.quantity_kg)::float8 AS high
      FROM sales s
      JOIN crops c ON c.id = s.crop_id
      WHERE s.farm_id = ${farmId}::uuid AND s.quantity_kg > 0 AND s.amount_inr > 0
      GROUP BY 1, 2, 3, 4, 5`;
  }

  // ── Customers ──

  /** The customer, if it belongs to this farm. */
  findCustomer(farmId: string, id: bigint) {
    return this.prisma.customer.findFirst({ where: { id, farmId }, select: CUSTOMER_SELECT });
  }

  findCustomerByClientId(farmId: string, clientId: string) {
    return this.prisma.customer.findUnique({ where: { farmId_clientId: { farmId, clientId } }, select: CUSTOMER_SELECT });
  }

  listCustomers(farmId: string, includeInactive: boolean, changedSince?: Date) {
    return this.prisma.customer.findMany({
      where: { farmId, active: includeInactive ? undefined : true, updatedAt: changedSince ? { gt: changedSince } : undefined },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: CUSTOMER_SELECT,
    });
  }

  createCustomer(data: {
    farmId: string;
    name: string;
    phone?: string;
    location?: string;
    clientId?: string;
    createdBy?: string;
  }) {
    return this.prisma.customer.create({ data, select: CUSTOMER_SELECT });
  }

  updateCustomer(
    id: bigint,
    data: { name?: string; phone?: string | null; location?: string | null; active?: boolean; updatedBy?: string },
    expected?: number,
  ) {
    return this.prisma.customer.update({
      where: versionedWhere(id, expected),
      data: { ...data, version: { increment: 1 } },
      select: CUSTOMER_SELECT,
    });
  }
}
