import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

const ORDER = [{ sortOrder: 'asc' as const }, { name: 'asc' as const }];
const ASSET_INCLUDE = {
  zone: { select: { id: true, name: true } },
  source: { select: { id: true, name: true, kind: true } },
} as const;
const DOCUMENT_INCLUDE = {
  zone: { select: { id: true, name: true } },
  asset: { select: { id: true, name: true, kind: true } },
} as const;

export interface AssetData {
  kind?: string;
  name?: string;
  zoneId?: bigint | null;
  sourceId?: bigint | null;
  details?: string | null;
  working?: boolean;
  installedOn?: Date | null;
  active?: boolean;
  sortOrder?: number;
}

export interface DocumentData {
  title?: string;
  kind?: string;
  expiresOn?: Date | null;
  datedOn?: Date | null;
  zoneId?: bigint | null;
  assetId?: bigint | null;
  notes?: string | null;
}

/** Data access for the farm's infrastructure and documents. No rules here. */
@Injectable()
export class FarmDefinitionRepository {
  constructor(private readonly prisma: PrismaService) {}

  listAssets(farmId: string, includeInactive: boolean) {
    return this.prisma.farmAsset.findMany({
      where: { farmId, ...(includeInactive ? {} : { active: true }) },
      orderBy: ORDER,
      include: ASSET_INCLUDE,
    });
  }

  findAsset(farmId: string, id: bigint) {
    return this.prisma.farmAsset.findFirst({ where: { id, farmId } });
  }

  createAsset(farmId: string, data: AssetData & { kind: string; name: string }) {
    return this.prisma.farmAsset.create({ data: { farmId, ...data }, include: ASSET_INCLUDE });
  }

  updateAsset(id: bigint, data: AssetData) {
    return this.prisma.farmAsset.update({ where: { id }, data, include: ASSET_INCLUDE });
  }

  findZone(farmId: string, id: bigint) {
    return this.prisma.zone.findFirst({ where: { id, farmId }, select: { id: true } });
  }

  listDocuments(farmId: string) {
    return this.prisma.farmDocument.findMany({
      where: { farmId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: DOCUMENT_INCLUDE,
    });
  }

  findDocument(farmId: string, id: bigint) {
    return this.prisma.farmDocument.findFirst({ where: { id, farmId } });
  }

  createDocument(
    farmId: string,
    data: DocumentData & { title: string; kind: string; url: string; contentType: string; createdById?: string },
  ) {
    return this.prisma.farmDocument.create({ data: { farmId, ...data }, include: DOCUMENT_INCLUDE });
  }

  updateDocument(id: bigint, data: DocumentData) {
    return this.prisma.farmDocument.update({ where: { id }, data, include: DOCUMENT_INCLUDE });
  }

  deleteDocument(id: bigint) {
    return this.prisma.farmDocument.delete({ where: { id } });
  }

  /** What was planted, per zone (one zone when given), in the order set for each. */
  listPlants(farmId: string, zoneId?: bigint) {
    return this.prisma.zonePlant.findMany({
      where: { farmId, ...(zoneId ? { zoneId } : {}) },
      orderBy: [{ zoneId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: { zone: { select: { id: true, name: true, description: true } } },
    });
  }
}
