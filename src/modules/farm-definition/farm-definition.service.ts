import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { farmPhotoPrefix } from '../../common/utils/photos';
import { UploadsService } from '../uploads/uploads.service';
import type {
  CreateAssetDto,
  CreateDocumentDto,
  UpdateAssetDto,
  UpdateDocumentDto,
} from './dto/farm-definition.dto';
import { FarmDefinitionRepository, type AssetData, type DocumentData } from './farm-definition.repository';
import { ASSET_KINDS, DOCUMENT_KINDS, PLANT_GROWTH, PLANT_LAYERS, WATER_SOURCES } from './kinds';

/** Text trimmed; blank → null when clearing, undefined when not sent. */
function text(v: string | null | undefined): string | null | undefined {
  return v === undefined ? undefined : v?.trim() || null;
}
function day(v: string | null | undefined): Date | null | undefined {
  return v === undefined ? undefined : v === null ? null : new Date(v);
}

/** A document's date: the date on the paper, else the day it was added. */
export function documentDate(d: { datedOn: Date | null; createdAt: Date }): Date {
  return d.datedOn ?? d.createdAt;
}

/** Newest first by `documentDate` (Gagan, Dec 2026: "sort document by date"); the latest added first on a tie. */
export function byDocumentDate<T extends { id: bigint; datedOn: Date | null; createdAt: Date }>(docs: T[]): T[] {
  return [...docs].sort((a, b) => documentDate(b).getTime() - documentDate(a).getTime() || Number(b.id - a.id));
}

/**
 * The farm's definition beyond its zones: infrastructure (tubewells,
 * tanks, irrigation systems, shade nets…) and documents (Owners only).
 * Every id sent is checked to belong to the farm.
 */
@Injectable()
export class FarmDefinitionService {
  constructor(
    private readonly repo: FarmDefinitionRepository,
    private readonly uploads: UploadsService,
  ) {}

  /** The kinds, with labels, for the app's pickers. */
  kinds() {
    return { assets: ASSET_KINDS, waterSources: WATER_SOURCES, documents: DOCUMENT_KINDS, plantLayers: PLANT_LAYERS, plantGrowth: PLANT_GROWTH };
  }

  listAssets(farmId: string, includeInactive = false) {
    return this.repo.listAssets(farmId, includeInactive);
  }

  async createAsset(farmId: string, dto: CreateAssetDto) {
    const [zoneId, sourceId] = await Promise.all([this.zone(farmId, dto.zoneId), this.asset(farmId, dto.sourceId, 'source')]);
    return this.unique(() =>
      this.repo.createAsset(farmId, {
        kind: dto.kind,
        name: dto.name.trim(),
        zoneId: zoneId ?? undefined,
        sourceId: sourceId ?? undefined,
        details: text(dto.details) ?? undefined,
        working: dto.working,
        installedOn: day(dto.installedOn) ?? undefined,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  async updateAsset(farmId: string, id: string, dto: UpdateAssetDto) {
    const item = await this.repo.findAsset(farmId, BigInt(id));
    if (!item) throw new NotFoundException('Item not found');
    const [zoneId, sourceId] = await Promise.all([this.zone(farmId, dto.zoneId), this.asset(farmId, dto.sourceId, 'source')]);
    if (sourceId === item.id) throw new BadRequestException("An item can't feed itself");
    const data: AssetData = {
      kind: dto.kind,
      name: dto.name?.trim(),
      zoneId,
      sourceId,
      details: text(dto.details),
      working: dto.working,
      installedOn: day(dto.installedOn),
      active: dto.active,
      sortOrder: dto.sortOrder,
    };
    return this.unique(() => this.repo.updateAsset(item.id, data));
  }

  /** What was planted in the farm's zones (e.g. the Miyawaki forest's species), one zone when `zoneId` is sent. */
  listPlants(farmId: string, zoneId?: string) {
    return this.repo.listPlants(farmId, zoneId ? BigInt(zoneId) : undefined);
  }

  /** Newest first by the date on the paper, else the day it was added; each carries that `date`. */
  async listDocuments(farmId: string) {
    return byDocumentDate(await this.repo.listDocuments(farmId)).map((d) => ({ ...d, date: documentDate(d) }));
  }

  async createDocument(farmId: string, userId: string | undefined, dto: CreateDocumentDto) {
    const prefix = farmPhotoPrefix(farmId);
    const url = dto.url;
    if (!prefix || !url.startsWith(`${prefix}documents/`) || /\.\.|[?#]/.test(url)) {
      throw new BadRequestException('Documents must be uploaded through the app');
    }
    const [zoneId, assetId] = await Promise.all([this.zone(farmId, dto.zoneId), this.asset(farmId, dto.assetId, 'item')]);
    return this.repo.createDocument(farmId, {
      title: dto.title.trim(),
      kind: dto.kind,
      url,
      contentType: dto.contentType,
      expiresOn: day(dto.expiresOn) ?? undefined,
      datedOn: day(dto.datedOn) ?? undefined,
      zoneId: zoneId ?? undefined,
      assetId: assetId ?? undefined,
      notes: text(dto.notes) ?? undefined,
      createdById: userId,
    });
  }

  async updateDocument(farmId: string, id: string, dto: UpdateDocumentDto) {
    const doc = await this.repo.findDocument(farmId, BigInt(id));
    if (!doc) throw new NotFoundException('Document not found');
    const [zoneId, assetId] = await Promise.all([this.zone(farmId, dto.zoneId), this.asset(farmId, dto.assetId, 'item')]);
    const data: DocumentData = {
      title: dto.title?.trim(),
      kind: dto.kind,
      expiresOn: day(dto.expiresOn),
      datedOn: day(dto.datedOn),
      zoneId,
      assetId,
      notes: text(dto.notes),
    };
    return this.repo.updateDocument(doc.id, data);
  }

  /** Deletes the record, then its file (best effort: a file left behind stays private). */
  /** Deletes the record, then its file (a file left behind is only wasted space, so that isn't an error). */
  async deleteDocument(farmId: string, id: string): Promise<void> {
    const doc = await this.repo.findDocument(farmId, BigInt(id));
    if (!doc) throw new NotFoundException('Document not found');
    await this.repo.deleteDocument(doc.id);
    // ".../object/public/<bucket>/<farmId>/documents/x.pdf" → "<farmId>/documents/x.pdf"
    const path = doc.url.split('/object/public/')[1]?.split('/').slice(1).join('/');
    if (path) await this.uploads.removeFile(path);
  }

  /** undefined: not sent; null: clear; else the zone's id after checking it is this farm's. */
  private async zone(farmId: string, id: string | null | undefined): Promise<bigint | null | undefined> {
    if (id == null) return id;
    const zone = await this.repo.findZone(farmId, BigInt(id));
    if (!zone) throw new BadRequestException('Unknown zone for this farm');
    return zone.id;
  }

  private async asset(farmId: string, id: string | null | undefined, what: string): Promise<bigint | null | undefined> {
    if (id == null) return id;
    const item = await this.repo.findAsset(farmId, BigInt(id));
    if (!item) throw new BadRequestException(`Unknown ${what} for this farm`);
    return item.id;
  }

  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('An item with this name already exists');
      throw e;
    }
  }
}
