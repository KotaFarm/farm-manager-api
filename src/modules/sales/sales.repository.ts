import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PERSON } from '../../common/utils/audit';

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
  notes?: string | null;
  updatedBy?: string;
}

export interface SaleFilter {
  farmId: string;
  from?: Date;
  to?: Date;
  cropId?: bigint;
  customerId?: bigint;
}

const CUSTOMER_SELECT = {
  id: true,
  name: true,
  phone: true,
  location: true,
  active: true,
  createdAt: true,
  updatedAt: true,
  enteredBy: PERSON,
  editedBy: PERSON,
} as const;

export type CustomerRecord = Prisma.CustomerGetPayload<{ select: typeof CUSTOMER_SELECT }>;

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

  update(id: bigint, data: UpdateSaleInput) {
    return this.prisma.sale.update({ where: { id }, data, include: SALE_INCLUDE });
  }

  delete(id: bigint) {
    return this.prisma.sale.delete({ where: { id } });
  }

  list(filter: SaleFilter, take: number, order: 'asc' | 'desc' = 'desc') {
    return this.prisma.sale.findMany({
      where: {
        farmId: filter.farmId,
        cropId: filter.cropId,
        customerId: filter.customerId,
        saleDate: filter.from || filter.to ? { gte: filter.from, lte: filter.to } : undefined,
      },
      orderBy: [{ saleDate: order }, { id: order }],
      take,
      include: SALE_INCLUDE,
    });
  }

  // ── Customers ──

  /** The customer, if it belongs to this farm. */
  findCustomer(farmId: string, id: bigint) {
    return this.prisma.customer.findFirst({ where: { id, farmId }, select: CUSTOMER_SELECT });
  }

  findCustomerByClientId(farmId: string, clientId: string) {
    return this.prisma.customer.findUnique({ where: { farmId_clientId: { farmId, clientId } }, select: CUSTOMER_SELECT });
  }

  listCustomers(farmId: string, includeInactive: boolean) {
    return this.prisma.customer.findMany({
      where: { farmId, active: includeInactive ? undefined : true },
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
  ) {
    return this.prisma.customer.update({ where: { id }, data, select: CUSTOMER_SELECT });
  }
}
