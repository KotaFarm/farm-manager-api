import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { editor, personLabel } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { NotificationsService } from '../notifications/notifications.service';
import { SalesRepository, type CustomerRecord, type SaleFilter, type SaleRecord } from './sales.repository';
import type {
  CreateCustomerDto,
  CreateSaleDto,
  SaleGroup,
  SaleQueryDto,
  SaleReportQueryDto,
  UpdateCustomerDto,
  UpdateSaleDto,
} from './dto/sale.dto';

const DEFAULT_LIST_LIMIT = 50;
/** Reports read at most this many sales (years for one farm). */
const MAX_ANALYSIS_ROWS = 20000;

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
    notes: s.notes,
    clientId: s.clientId,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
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
    const [existing, crop, customer] = await Promise.all([
      dto.clientId ? this.repo.findByClientId(ctx.farmId, dto.clientId) : null,
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
      dto.customerId ? this.repo.findCustomer(ctx.farmId, BigInt(dto.customerId)) : undefined,
    ]);
    if (existing) return toSaleView(existing);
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
        if (again) return toSaleView(again);
      }
      throw e;
    }
  }

  /** Recent sales, newest first. */
  async list(ctx: FarmContext, q: SaleQueryDto) {
    const rows = await this.repo.list(this.filter(ctx, q), q.limit ?? DEFAULT_LIST_LIMIT);
    return rows.map(toSaleView);
  }

  async update(ctx: FarmContext, id: string, dto: UpdateSaleDto) {
    const [sale, crop, customer] = await Promise.all([
      this.repo.findById(ctx.farmId, BigInt(id)),
      dto.cropId ? this.repo.findCrop(ctx.farmId, BigInt(dto.cropId)) : undefined,
      dto.customerId ? this.repo.findCustomer(ctx.farmId, BigInt(dto.customerId)) : undefined,
    ]);
    if (!sale) throw new NotFoundException('Sale not found');
    if (crop === null) throw new BadRequestException('Unknown crop');
    if (customer === null) throw new BadRequestException('Unknown customer');
    const updated = await this.repo.update(sale.id, {
      saleDate: dto.saleDate ? new Date(dto.saleDate) : undefined,
      cropId: dto.cropId === null ? null : crop?.id,
      quantityKg: dto.quantityKg,
      amountInr: dto.amountInr,
      customerId: dto.customerId === null ? null : customer?.id,
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      updatedBy: editor(ctx.principal),
    });
    return toSaleView(updated);
  }

  async remove(ctx: FarmContext, id: string) {
    const sale = await this.repo.findById(ctx.farmId, BigInt(id));
    if (!sale) throw new NotFoundException('Sale not found');
    await this.repo.delete(sale.id);
    return { deleted: true };
  }

  /** Rupees and kilograms by crop, month or customer. */
  async report(ctx: FarmContext, q: SaleReportQueryDto) {
    const rows = await this.repo.list(this.filter(ctx, q), MAX_ANALYSIS_ROWS, 'asc');
    const groups = new Map<string, { key: string; label: string; amountInr: number; quantityKg: number; count: number }>();
    let amount = 0;
    let kg = 0;
    for (const s of rows) {
      const { key, label } = groupKey(q.groupBy, s);
      let g = groups.get(key);
      if (!g) {
        g = { key, label, amountInr: 0, quantityKg: 0, count: 0 };
        groups.set(key, g);
      }
      const inr = Number(s.amountInr);
      const q2 = s.quantityKg === null ? 0 : Number(s.quantityKg);
      g.amountInr += inr;
      g.quantityKg += q2;
      g.count += 1;
      amount += inr;
      kg += q2;
    }
    return {
      groupBy: q.groupBy,
      from: q.from ?? null,
      to: q.to ?? null,
      totals: { amountInr: round2(amount), quantityKg: round2(kg), count: rows.length },
      groups: [...groups.values()]
        .map((g) => ({ ...g, amountInr: round2(g.amountInr), quantityKg: round2(g.quantityKg) }))
        .sort((x, y) => y.amountInr - x.amountInr || x.label.localeCompare(y.label)),
    };
  }

  // ── Customers ──

  async listCustomers(ctx: FarmContext, includeInactive: boolean) {
    return (await this.repo.listCustomers(ctx.farmId, includeInactive)).map(toCustomerView);
  }

  /** Add a buyer. Safe to retry with the same clientId. */
  async createCustomer(ctx: FarmContext, dto: CreateCustomerDto) {
    if (dto.clientId) {
      const existing = await this.repo.findCustomerByClientId(ctx.farmId, dto.clientId);
      if (existing) return toCustomerView(existing);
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
        if (again) return toCustomerView(again);
      }
      throw e;
    }
  }

  async updateCustomer(ctx: FarmContext, id: string, dto: UpdateCustomerDto) {
    const customer = await this.repo.findCustomer(ctx.farmId, BigInt(id));
    if (!customer) throw new NotFoundException('Customer not found');
    const updated = await this.repo.updateCustomer(customer.id, {
      name: dto.name?.trim(),
      phone: dto.phone === undefined ? undefined : dto.phone?.trim() || null,
      location: dto.location === undefined ? undefined : dto.location?.trim() || null,
      active: dto.active,
      updatedBy: editor(ctx.principal),
    });
    return toCustomerView(updated);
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

function groupKey(groupBy: SaleGroup, s: SaleRecord): { key: string; label: string } {
  switch (groupBy) {
    case 'crop':
      return s.crop ? { key: `crop:${s.crop.id}`, label: s.crop.name } : { key: 'crop:none', label: 'Other goods' };
    case 'month': {
      const month = s.saleDate.toISOString().slice(0, 7);
      return { key: `month:${month}`, label: month };
    }
    case 'customer':
      return s.customer
        ? { key: `customer:${s.customer.id}`, label: s.customer.name }
        : { key: 'customer:none', label: 'Walk-in' };
  }
}
