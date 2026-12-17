import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { editor, personLabel } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { updateOrConflict } from '../../common/http/if-match';
import { replayed } from '../../common/http/replay';
import { NotificationsService } from '../notifications/notifications.service';
import { SalesRepository, type CustomerRecord, type SaleFilter, type SaleRecord } from './sales.repository';
import { decodeCursor, pageOf } from '../../common/utils/query.dto';
import { toSalePrices } from './sale-prices.logic';
import type {
  CreateCustomerDto,
  CreateSaleDto,
  SaleQueryDto,
  SaleReportQueryDto,
  UpdateCustomerDto,
  UpdateSaleDto,
} from './dto/sale.dto';

const DEFAULT_LIST_LIMIT = 50;

/** A sale is either to a buyer on the list or at a market, never both. */
export const MARKET_NO_BUYER = 'A market sale has no buyer. Pick the market or a buyer, not both.';

/** Rupees or kilograms, rounded to 2 decimals (avoids 0.1 + 0.2 noise). */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** API shape of a sale. */
export function toSaleView(s: SaleRecord) {
  return {
    id: s.id,
    saleDate: s.saleDate,
    crop: s.crop,
    quantityKg: s.quantityKg === null ? null : Number(s.quantityKg),
    amountInr: Number(s.amountInr),
    customer: s.customer,
    market: s.market,
    notes: s.notes,
    clientId: s.clientId,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    version: s.version,
    enteredByLabel: personLabel(s.enteredBy) ?? 'Unknown',
    editedByLabel: personLabel(s.editedBy),
  };
}

/** API shape of a customer, with who added and last edited them. */
export function toCustomerView(c: CustomerRecord) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    location: c.location,
    active: c.active,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    version: c.version,
    enteredByLabel: personLabel(c.enteredBy),
    editedByLabel: personLabel(c.editedBy),
  };
}

/** Rules for sales and customers: recording, fixing mistakes, totals. */
@Injectable()
export class SalesService {
  constructor(
    private readonly repo: SalesRepository,
    private readonly notifications: NotificationsService,
  ) {}

  /** Record a sale. Safe to retry: a known clientId returns the saved sale. */
  async create(ctx: FarmContext, dto: CreateSaleDto) {
    if (dto.market && dto.customerId) throw new BadRequestException(MARKET_NO_BUYER);
    const [existing, crop, customer] = await Promise.all([
      dto.clientId ? this.repo.findByClientId(ctx.farmId, dto.clientId) : null,
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
      dto.customerId ? this.repo.findCustomer(ctx.farmId, BigInt(dto.customerId)) : undefined,
    ]);
    if (existing) return replayed(toSaleView(existing));
    if (crop === null) throw new BadRequestException('Unknown crop');
    if (customer === null) throw new BadRequestException('Unknown customer');

    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        saleDate: new Date(dto.saleDate),
        cropId: crop?.id,
        quantityKg: dto.quantityKg,
        amountInr: dto.amountInr,
        customerId: customer?.id,
        market: dto.market || undefined,
        notes: dto.notes?.trim() || undefined,
        clientId: dto.clientId,
        createdBy: ctx.principal.kind === 'member' ? ctx.principal.userId : undefined,
      });
      const view = toSaleView(created);
      // Only a new sale: a retry of one already saved returned above.
      this.notifications.newSale(ctx, view);
      return view;
    } catch (e) {
      // Two copies of the same offline sale arrived at once: keep the first.
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(toSaleView(again));
      }
      throw e;
    }
  }

  /** Recent sales, newest first. */
  async list(ctx: FarmContext, q: SaleQueryDto) {
    const limit = q.limit ?? DEFAULT_LIST_LIMIT;
    const after = q.paged && q.cursor ? decodeCursor(q.cursor) : undefined;
    const rows = await this.repo.list(this.filter(ctx, q), q.paged ? limit + 1 : limit, after);
    return pageOf(rows, limit, q.paged, toSaleView, (s) => ({ date: s.saleDate, id: s.id }));
  }

  /** Up to `limit` recent sales as a plain list (the owner phone's records copy); `changedSince` keeps only changes. */
  async recent(ctx: FarmContext, limit: number, changedSince?: Date) {
    return (await this.repo.list({ ...this.filter(ctx, {}), changedSince }, limit)).map(toSaleView);
  }

  async update(ctx: FarmContext, id: string, dto: UpdateSaleDto, expected?: number) {
    if (dto.market && dto.customerId) throw new BadRequestException(MARKET_NO_BUYER);
    const [sale, crop, customer] = await Promise.all([
      this.repo.findById(ctx.farmId, BigInt(id)),
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
      dto.customerId ? this.repo.findCustomer(ctx.farmId, BigInt(dto.customerId)) : undefined,
    ]);
    if (!sale) throw new NotFoundException('Sale not found');
    if (crop === null) throw new BadRequestException('Unknown crop');
    if (customer === null) throw new BadRequestException('Unknown customer');
    const updated = await updateOrConflict(expected, () => this.repo.update(sale.id, {
      saleDate: dto.saleDate ? new Date(dto.saleDate) : undefined,
      cropId: dto.cropId === null ? null : crop?.id,
      quantityKg: dto.quantityKg,
      amountInr: dto.amountInr,
      // A market sale has no buyer: marking it clears the buyer, picking a buyer unmarks it.
      customerId: dto.customerId === null || dto.market ? null : customer?.id,
      market: customer ? false : dto.market,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      updatedBy: editor(ctx.principal),
    }, expected));
    return toSaleView(updated);
  }

  async remove(ctx: FarmContext, id: string) {
    const sale = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!sale) throw new NotFoundException('Sale not found');
    await this.repo.delete(ctx.farmId, sale.id);
  }

  /** Rupees and kilograms by crop, month or customer. */
  async report(ctx: FarmContext, q: SaleReportQueryDto) {
    const rows = await this.repo.reportGroups(this.filter(ctx, q), q.groupBy);
    let amount = 0;
    let kg = 0;
    let count = 0;
    const groups = rows.map((r) => {
      const g = { key: r.key, label: r.label, amountInr: Number(r.amountInr), quantityKg: Number(r.quantityKg), count: Number(r.count) };
      amount += g.amountInr;
      kg += g.quantityKg;
      count += g.count;
      return g;
    });
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { amountInr: round2(amount), quantityKg: round2(kg), count },
      groups: groups
        .map((g) => ({ ...g, amountInr: round2(g.amountInr), quantityKg: round2(g.quantityKg) }))
        .sort((x, y) => y.amountInr - x.amountInr || x.label.localeCompare(y.label)),
    };
  }

  // ── Customers ──

  async listCustomers(ctx: FarmContext, includeInactive: boolean, changedSince?: Date) {
    return (await this.repo.listCustomers(ctx.farmId, includeInactive, changedSince)).map(toCustomerView);
  }

  /** Add a buyer. Safe to retry with the same clientId. */
  async createCustomer(ctx: FarmContext, dto: CreateCustomerDto) {
    if (dto.clientId) {
      const existing = await this.repo.findCustomerByClientId(ctx.farmId, dto.clientId);
      if (existing) return replayed(toCustomerView(existing));
    }
    try {
      return toCustomerView(
        await this.repo.createCustomer({
          farmId: ctx.farmId,
          name: dto.name.trim(),
          phone: dto.phone?.trim() || undefined,
          location: dto.location?.trim() || undefined,
          clientId: dto.clientId,
          createdBy: editor(ctx.principal),
        }),
      );
    } catch (e) {
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findCustomerByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(toCustomerView(again));
      }
      throw e;
    }
  }

  async updateCustomer(ctx: FarmContext, id: string, dto: UpdateCustomerDto, expected?: number) {
    const customer = await this.repo.findCustomer(ctx.farmId, BigInt(id));
    if (!customer) throw new NotFoundException('Customer not found');
    const updated = await updateOrConflict(expected, () => this.repo.updateCustomer(customer.id, {
      name: dto.name?.trim(),
      phone: dto.phone === undefined ? undefined : dto.phone?.trim() || null,
      location: dto.location === undefined ? undefined : dto.location?.trim() || null,
      active: dto.active,
      updatedBy: editor(ctx.principal),
    }, expected));
    return toCustomerView(updated);
  }

  /**
   * Each crop's price per kg by calendar month, all time, with the months
   * that paid best (`toSalePrices`). Prices only, from sales that have
   * kilograms.
   */
  async prices(ctx: FarmContext) {
    return toSalePrices(await this.repo.priceGroups(ctx.farmId));
  }

  private filter(ctx: FarmContext, q: { from?: string; to?: string; cropId?: string; customerId?: string }): SaleFilter {
    return {
      farmId: ctx.farmId,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
      cropId: q.cropId ? BigInt(q.cropId) : undefined,
      customerId: q.customerId ? BigInt(q.customerId) : undefined,
    };
  }
}

