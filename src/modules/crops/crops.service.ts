import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { AssistService } from '../assist/assist.service';
import type { CropHindi, CropHindiAsk } from '../assist/crop-hindi.logic';
import { CropsRepository } from './crops.repository';
import type { CreateCropDto, UpdateCropDto } from './dto/crop.dto';
import { hindiCropName } from './hindi-names';

/** Longest a crop save waits for Claude's Hindi; past it the crop is saved without. */
export const HINDI_WAIT_MS = 8_000;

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
  constructor(
    private readonly repo: CropsRepository,
    @Optional() private readonly assist?: AssistService,
  ) {}

  /**
   * Turn a typed crop name (canonical or vernacular) into a Crop row.
   * Resolves aliases; creates a new canonical crop if it's genuinely new.
   */
  async resolveOrCreate(farmId: string, rawName: string) {
    const name = rawName.trim();
    const existing = await this.repo.findByNameOrAlias(farmId, name);
    return existing ?? this.repo.create(farmId, name, hindiCropName(name));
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

  /**
   * Add a crop. Hindi left out is filled in: the name from the built-in
   * list (`hindiCropName`), else Claude (with the description) when the
   * farm has the form helper on; the owner can change both later.
   */
  async create(farm: FarmContext, dto: CreateCropDto) {
    const farmId = farm.farmId;
    const name = dto.name.trim();
    const same = await this.repo.findByNameOrAlias(farmId, name);
    if (same) throw new ConflictException(`"${same.name}" is already on the list${same.active ? '' : ' (hidden: show it again)'}`);
    const description = dto.description?.trim() || null;
    const hindi = await this.hindiFor(farm, {
      name,
      localName: dto.localName?.trim() || null,
      description,
      localDescription: dto.localDescription?.trim() || null,
      redoName: false,
      redoDescription: false,
    });
    return this.unique(() =>
      this.repo.add(farmId, {
        name,
        localName: hindi.localName,
        category: dto.category,
        notes: dto.notes?.trim() || null,
        description,
        localDescription: hindi.localDescription,
        shelfLifeDays: dto.shelfLifeDays ?? null,
      }),
    );
  }

  /**
   * Change a crop. Hindi follows the English: when the name (or the
   * description) changes and its Hindi isn't changed with it, or the Hindi
   * is cleared, it is filled in again as on create. Hindi the owner types
   * is kept as typed.
   */
  async update(farm: FarmContext, id: string, dto: UpdateCropDto) {
    const farmId = farm.farmId;
    const crop = await this.found(farmId, id);
    const name = dto.name?.trim();
    const renamed = name !== undefined && name !== crop.name;
    if (renamed) {
      const same = await this.repo.findByNameOrAlias(farmId, name);
      if (same && same.id !== crop.id) throw new ConflictException(`"${same.name}" is already on the list`);
    }
    const description = dto.description === undefined ? crop.description : dto.description.trim() || null;
    const localName = dto.localName === undefined ? crop.localName : dto.localName.trim() || null;
    const localDescription = dto.localDescription === undefined ? crop.localDescription : dto.localDescription.trim() || null;
    const words = [dto.name, dto.localName, dto.description, dto.localDescription].some((v) => v !== undefined);
    const hindi = words
      ? await this.hindiFor(farm, {
          name: name ?? crop.name,
          localName,
          description,
          localDescription,
          redoName: renamed && localName === crop.localName,
          redoDescription: description !== crop.description && localDescription === crop.localDescription,
        })
      : { localName: undefined, localDescription: undefined };
    return this.unique(() =>
      this.repo.update(
        crop.id,
        {
          name: renamed ? name : undefined,
          localName: words && hindi.localName !== crop.localName ? hindi.localName : undefined,
          category: dto.category,
          notes: dto.notes === undefined ? undefined : dto.notes.trim() || null,
          description: dto.description === undefined ? undefined : description,
          localDescription: words && hindi.localDescription !== crop.localDescription ? hindi.localDescription : undefined,
          shelfLifeDays: dto.shelfLifeDays,
          stockOverride: dto.stockOverride,
          active: dto.active,
        },
        // A case-only change ("okra" → "Okra") needs no alias: names match without case.
        renamed && name.toLowerCase() !== crop.name.toLowerCase() ? crop.name : undefined,
      ),
    );
  }

  /**
   * The crop's Hindi name and description. A missing one, or one to redo
   * because its English changed, comes from the built-in list (names) or
   * Claude. No description means no Hindi description. Claude off, over a
   * limit, failing or slower than HINDI_WAIT_MS: saved without it (null).
   */
  private async hindiFor(
    farm: FarmContext,
    c: { name: string; localName: string | null; description: string | null; localDescription: string | null; redoName: boolean; redoDescription: boolean },
  ): Promise<CropHindi> {
    let localName = c.redoName ? null : c.localName;
    localName ??= hindiCropName(c.name);
    const localDescription = !c.description ? null : c.redoDescription ? null : c.localDescription;
    const ask: CropHindiAsk = {
      ...(localName ? {} : { name: c.name }),
      ...(c.description && !localDescription ? { description: c.description } : {}),
    };
    if (!ask.name && !ask.description) return { localName, localDescription };
    const asked = await this.askClaude(farm, ask);
    return { localName: localName ?? asked?.localName ?? null, localDescription: localDescription ?? asked?.localDescription ?? null };
  }

  private async askClaude(farm: FarmContext, ask: CropHindiAsk): Promise<CropHindi | null> {
    if (!this.assist) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      // Off for this farm, over a limit or no answer: saved without, the owner can type it.
      this.assist.cropHindi(farm, ask).catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), HINDI_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    return answer;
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
