import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { CropsRepository } from './crops.repository';
import type { CreateCropDto, UpdateCropDto } from './dto/crop.dto';

type Uses = { harvests: number; sales: number; plantings: number; trees: number; zones: number };

/** How many records point at a crop. */
function usedBy(c: Uses): number {
  return c.harvests + c.sales + c.plantings + c.trees + c.zones;
}

/** Prisma: a row still points here (foreign key), e.g. a harvest saved a moment ago. */
function isStillUsed(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2003';
}

/**
 * The farm's crop list. Harvests, sales, plantings, trees and fields point
 * at a crop by id, so a rename shows everywhere at once; the old name is
 * kept as an alias so imports and typed names still find it. A crop that
 * any record uses is hidden (active: false), never deleted; only an unused
 * crop is deleted.
 */
/** How far back `recentHarvests` counts. */
export const RECENT_DAYS = 30;

@Injectable()
export class CropsService {
  constructor(private readonly repo: CropsRepository) {}

  /**
   * Turn a typed crop name (canonical or vernacular) into a Crop row.
   * Resolves aliases; creates a new canonical crop if it's genuinely new.
   */
  async resolveOrCreate(farmId: string, rawName: string) {
    const name = rawName.trim();
    const existing = await this.repo.findByNameOrAlias(farmId, name);
    return existing ?? this.repo.create(farmId, name);
  }

  /**
   * Active crops, A–Z, each with `recentHarvests`: harvests the whole farm
   * logged in the last RECENT_DAYS days. Pickers put the busy crops first
   * (a worker sees only their own entries, so this is how their phone
   * learns what the farm is picking now). A count, never who or how much.
   */
  async list(farmId: string, now: Date = new Date()) {
    const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000);
    const crops = await this.repo.list(farmId, since);
    return crops.map(({ _count, ...c }) => ({ ...c, recentHarvests: _count.harvests }));
  }

  /** Every crop, hidden ones too, each with `uses` (records pointing at it). */
  async listAll(farmId: string) {
    const crops = await this.repo.listAll(farmId);
    return crops.map(({ _count, ...c }) => ({ ...c, uses: usedBy(_count) }));
  }

  async create(farmId: string, dto: CreateCropDto) {
    const name = dto.name.trim();
    const same = await this.repo.findByNameOrAlias(farmId, name);
    if (same) throw new ConflictException(`"${same.name}" is already on the list${same.active ? '' : ' (hidden: show it again)'}`);
    return this.unique(() =>
      this.repo.add(farmId, {
        name,
        localName: dto.localName?.trim() || null,
        category: dto.category,
        notes: dto.notes?.trim() || null,
        description: dto.description?.trim() || null,
        shelfLifeDays: dto.shelfLifeDays ?? null,
      }),
    );
  }

  async update(farmId: string, id: string, dto: UpdateCropDto) {
    const crop = await this.found(farmId, id);
    const name = dto.name?.trim();
    const renamed = name !== undefined && name !== crop.name;
    if (renamed) {
      const same = await this.repo.findByNameOrAlias(farmId, name);
      if (same && same.id !== crop.id) throw new ConflictException(`"${same.name}" is already on the list`);
    }
    return this.unique(() =>
      this.repo.update(
        crop.id,
        {
          name: renamed ? name : undefined,
          localName: dto.localName === undefined ? undefined : dto.localName.trim() || null,
          category: dto.category,
          notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
          description: dto.description === undefined ? undefined : dto.description.trim() || null,
          shelfLifeDays: dto.shelfLifeDays,
          stockOverride: dto.stockOverride,
          active: dto.active,
        },
        // A case-only change ("okra" → "Okra") needs no alias: names match without case.
        renamed && name.toLowerCase() !== crop.name.toLowerCase() ? crop.name : undefined,
      ),
    );
  }

  /** Delete an unused crop; hide one that records use. Says which happened. */
  async remove(farmId: string, id: string): Promise<{ removed: 'deleted' | 'hidden' }> {
    const crop = await this.found(farmId, id);
    if (usedBy(crop._count) === 0) {
      try {
        await this.repo.delete(crop.id);
        return { removed: 'deleted' };
      } catch (e) {
        if (!isStillUsed(e)) throw e;
      }
    }
    await this.repo.update(crop.id, { active: false });
    return { removed: 'hidden' };
  }

  private async found(farmId: string, id: string) {
    const crop = await this.repo.find(farmId, BigInt(id));
    if (!crop) throw new NotFoundException('Crop not found');
    return crop;
  }

  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('A crop with this name already exists');
      throw e;
    }
  }
}
