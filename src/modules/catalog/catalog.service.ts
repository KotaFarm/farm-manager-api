import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { AssistService } from '../assist/assist.service';
import { MAX_ZONE_NAMES } from '../assist/zone-hindi.logic';
import { HINDI_WAIT_MS } from '../crops/crops.service';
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
 * keep their meaning. Zones get a Hindi name for workers: typed by the
 * owner, else written by Claude (the form help's switch and limits).
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly repo: CatalogRepository,
    @Optional() private readonly assist?: AssistService,
  ) {}

  listZones(farmId: string, includeInactive = false) {
    return this.repo.listZones(farmId, includeInactive);
  }

  /** Add a zone; a Hindi name left out is filled in by Claude when it can (else saved without). */
  async createZone(farm: FarmContext, dto: CreateZoneDto) {
    const farmId = farm.farmId;
    const name = dto.name.trim();
    const typed = dto.localName?.trim();
    const [cropId, localName] = await Promise.all([
      dto.cropId ? this.checkCrop(farmId, dto.cropId) : undefined,
      typed || this.hindiFor(farm, name),
    ]);
    return this.unique('zone', () =>
      this.repo.createZone(farmId, {
        name,
        localName: localName ?? undefined,
        cropId,
        area: dto.area ?? undefined,
        description: dto.description?.trim() || undefined,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  /**
   * Change a zone. Hindi follows the English like crops' names: a rename
   * without new Hindi, a cleared Hindi name, or a zone that has none gets
   * Claude's again (kept as it was when Claude can't). Hindi the owner
   * types is kept.
   */
  async updateZone(farm: FarmContext, id: string, dto: UpdateZoneDto) {
    const farmId = farm.farmId;
    const zone = await this.repo.findZone(farmId, BigInt(id));
    if (!zone) throw new NotFoundException('Zone not found');
    let cropId: bigint | null | undefined;
    if (dto.cropId === null) cropId = null;
    else if (dto.cropId !== undefined) cropId = await this.checkCrop(farmId, dto.cropId);
    const name = dto.name?.trim();
    const sent = dto.localName?.trim();
    const renamed = name !== undefined && name !== zone.name;
    const sameHindi = sent === undefined || sent === zone.localName;
    let localName: string | null | undefined = sent && !sameHindi ? sent : undefined;
    if (sent === '' || (renamed && sameHindi) || (!zone.localName && sent === undefined)) {
      const asked = await this.hindiFor(farm, name ?? zone.name);
      // Cleared: Claude's or none. Renamed: Claude's or none (the old Hindi named the old place). Missing: Claude's or as it was.
      localName = asked ?? (sent === '' || renamed ? null : undefined);
    }
    return this.unique('zone', () =>
      this.repo.updateZone(zone.id, {
        name,
        localName,
        cropId,
        area: dto.area,
        description: dto.description === undefined ? undefined : dto.description.trim() || null,
        active: dto.active,
        sortOrder: dto.sortOrder,
      }),
    );
  }

  /**
   * Hindi names for every active zone that has none, in one Claude call
   * (the owner's "Fill in Hindi names"). Refusals (off, over a limit) are
   * the form help's own 403 / 429. Answers the zone list.
   */
  async fillZoneHindi(farm: FarmContext) {
    const zones = (await this.repo.listZones(farm.farmId, false)).filter((z) => !z.localName).slice(0, MAX_ZONE_NAMES);
    if (zones.length && this.assist) {
      const names = await this.assist.zoneHindi(farm, zones.map((z) => z.name));
      const found = zones.map((z, i) => ({ id: z.id, localName: names[i] })).filter((z): z is { id: bigint; localName: string } => !!z.localName);
      if (found.length) await this.repo.setZoneLocalNames(found);
    }
    return this.repo.listZones(farm.farmId, false);
  }

  /** Claude's Hindi name for one zone, or null (off, over a limit, failing or slower than HINDI_WAIT_MS). */
  private async hindiFor(farm: FarmContext, name: string): Promise<string | null> {
    if (!this.assist) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      this.assist
        .zoneHindi(farm, [name])
        .then((names) => names[0])
        .catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), HINDI_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    return answer;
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
