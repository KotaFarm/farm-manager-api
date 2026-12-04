import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { CatalogRepository } from './catalog.repository';
import type {
  CreateActivityTypeDto,
  CreateZoneDto,
  UpdateActivityTypeDto,
  UpdateZoneDto,
} from './dto/catalog.dto';

/**
 * Rules for the farm's pick-lists: zones (where) and activity types (what).
 * Entries are hidden (active: false), never deleted, so old work-log lines
 * keep their meaning.
 */
@Injectable()
export class CatalogService {
  constructor(private readonly repo: CatalogRepository) {}

  listZones(farmId: string, includeInactive = false) {
    return this.repo.listZones(farmId, includeInactive);
  }

  async createZone(farmId: string, dto: CreateZoneDto) {
    const cropId = dto.cropId ? await this.checkCrop(farmId, dto.cropId) : undefined;
    return this.unique('zone', () =>
      this.repo.createZone(farmId, {
        name: dto.name.trim(),
        cropId,
        area: dto.area ?? undefined,
        description: dto.description?.trim() || undefined,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  async updateZone(farmId: string, id: string, dto: UpdateZoneDto) {
    const zone = await this.repo.findZone(farmId, BigInt(id));
    if (!zone) throw new NotFoundException('Zone not found');
    let cropId: bigint | null | undefined;
    if (dto.cropId === null) cropId = null;
    else if (dto.cropId !== undefined) cropId = await this.checkCrop(farmId, dto.cropId);
    return this.unique('zone', () =>
      this.repo.updateZone(zone.id, {
        name: dto.name?.trim(),
        cropId,
        area: dto.area,
        description: dto.description === undefined ? undefined : dto.description.trim() || null,
        active: dto.active,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  listActivityTypes(farmId: string, includeInactive = false) {
    return this.repo.listActivityTypes(farmId, includeInactive);
  }

  createActivityType(farmId: string, dto: CreateActivityTypeDto) {
    return this.unique('activity type', () =>
      this.repo.createActivityType(farmId, {
        name: dto.name.trim(),
        localName: dto.localName?.trim(),
        icon: dto.icon,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  async updateActivityType(farmId: string, id: string, dto: UpdateActivityTypeDto) {
    const type = await this.repo.findActivityType(farmId, BigInt(id));
    if (!type) throw new NotFoundException('Activity type not found');
    return this.unique('activity type', () =>
      this.repo.updateActivityType(type.id, {
        name: dto.name?.trim(),
        localName: dto.localName?.trim(),
        icon: dto.icon,
        active: dto.active,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  private async checkCrop(farmId: string, cropId: string): Promise<bigint> {
    const crop = await this.repo.findCrop(farmId, BigInt(cropId));
    if (!crop) throw new BadRequestException('Unknown crop for this farm');
    return crop.id;
  }

  private async unique<T>(what: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException(`A ${what} with this name already exists`);
      throw e;
    }
  }
}
