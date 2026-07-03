import { Injectable, NotFoundException } from '@nestjs/common';
import { HarvestsRepository } from './harvests.repository';
import { CropsService } from '../crops/crops.service';
import { FarmsService } from '../farms/farms.service';
import { CreateHarvestDto } from './dto/create-harvest.dto';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';

@Injectable()
export class HarvestsService {
  constructor(
    private readonly repo: HarvestsRepository,
    private readonly crops: CropsService,
    private readonly farms: FarmsService,
  ) {}

  /**
   * Add a harvest. The farm comes from the X-Farm-Id header (validated
   * against the user's memberships), falling back to the primary farm.
   * Resolves the crop by name/alias within that farm.
   */
  async create(user: AuthUser, dto: CreateHarvestDto, requestedFarmId?: string) {
    const membership = await this.farms.resolveFarmForUser(user.id, requestedFarmId);
    const farmId = membership.farmId;

    const crop = await this.crops.resolveOrCreate(farmId, dto.crop);

    return this.repo.create({
      farmId,
      cropId: crop.id,
      harvestDate: new Date(dto.harvestDate),
      weightKg: dto.weightKg,
      quality: dto.quality,
      unitCount: dto.unitCount,
      unitLabel: dto.unitLabel,
      notes: dto.notes,
      createdBy: user.id,
      photos: dto.photos,
    });
  }

  async listForFarm(user: AuthUser, requestedFarmId?: string, limit?: number) {
    const membership = await this.farms.resolveFarmForUser(user.id, requestedFarmId);
    return this.repo.listForFarm(membership.farmId, limit);
  }

  /** Public read for the Harvest Meter — by farm slug, no auth. */
  async publicListBySlug(slug: string, limit?: number) {
    const farm = await this.farms.findBySlug(slug);
    if (!farm) throw new NotFoundException('Farm not found');
    return this.repo.publicListForFarm(farm.id, limit);
  }
}
