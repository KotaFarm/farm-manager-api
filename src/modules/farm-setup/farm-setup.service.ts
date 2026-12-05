import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../common/guards/jwt-auth.guard';
import { OWNER, memberPermissions } from '../../common/auth/permissions';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import type { CreateFarmDto, FarmProfileDto, UpdateFarmProfileDto } from './dto/farm-setup.dto';
import { FarmSetupRepository, type FarmProfileData } from './farm-setup.repository';
import { STARTER_WORK_TYPES, cleanNames, freeSlug, slugify, validTimezone } from './starter';

/** How many farms one person may set up in the app (more: write to us). */
export const MAX_FARMS_PER_PERSON = 3;

/**
 * Self-serve farm setup: a signed-in Google user makes a farm and becomes
 * its Owner; Owners keep the farm's profile (name, area, place, map pin).
 */
@Injectable()
export class FarmSetupService {
  constructor(private readonly repo: FarmSetupRepository) {}

  /**
   * Whether new farms can be set up here (FARM_SIGNUP=off closes it, e.g.
   * while the App Store treats the app as invite-only). The app asks before
   * showing the "Set up your farm" form.
   */
  signup() {
    return { open: process.env.FARM_SIGNUP !== 'off' };
  }

  /**
   * Make a farm with the caller as Owner, the starter work types, and any
   * fields and crops given. Answers like GET /v1/farms, so the app can open it.
   * FARM_SIGNUP=off on the server turns this off.
   */
  async create(user: AuthUser, dto: CreateFarmDto) {
    if (!this.signup().open) {
      throw new ForbiddenException("New farms can't be set up right now. Please write to us.");
    }
    if ((await this.repo.countCreatedBy(user.id)) >= MAX_FARMS_PER_PERSON) {
      throw new ForbiddenException(
        `You have already set up ${MAX_FARMS_PER_PERSON} farms. Please write to us if you need more.`,
      );
    }
    const name = dto.name.trim();
    const profile = cleanProfile(dto);
    if (profile.area != null && !profile.areaUnit) profile.areaUnit = 'acre';
    const base = slugify(name);
    const farm = {
      userId: user.id,
      email: user.email,
      name,
      profile,
      fields: cleanNames(dto.fields),
      crops: cleanNames(dto.crops),
      workTypes: STARTER_WORK_TYPES,
    };
    let created;
    try {
      created = await this.repo.createFarm({ ...farm, slug: freeSlug(base, await this.repo.slugsLike(base)) });
    } catch (e) {
      // Someone took the same short name a moment ago: look again, once.
      if (!isUniqueViolation(e)) throw e;
      created = await this.repo.createFarm({ ...farm, slug: freeSlug(base, await this.repo.slugsLike(base)) });
    }
    return { ...created, role: OWNER, permissions: memberPermissions(OWNER) };
  }

  async profile(farmId: string) {
    const farm = await this.repo.findProfile(farmId);
    if (!farm) throw new NotFoundException('Farm not found');
    return farm;
  }

  updateProfile(farmId: string, dto: UpdateFarmProfileDto) {
    const data: FarmProfileData & { name?: string } = cleanProfile(dto);
    if (dto.name !== undefined) data.name = dto.name.trim();
    return this.repo.updateProfile(farmId, data);
  }
}

/** Trimmed text (blank → null), checked time zone and map pin. Unsent fields stay unsent. */
function cleanProfile(dto: FarmProfileDto): FarmProfileData {
  if ((dto.latitude === undefined) !== (dto.longitude === undefined)) {
    throw new BadRequestException('Send latitude and longitude together');
  }
  if ((dto.latitude === null) !== (dto.longitude === null)) {
    throw new BadRequestException('Send latitude and longitude together');
  }
  if (dto.timezone !== undefined && !validTimezone(dto.timezone)) {
    throw new BadRequestException('Unknown time zone');
  }
  const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
  const out: FarmProfileData = {
    area: dto.area,
    areaUnit: dto.areaUnit,
    place: text(dto.place),
    state: text(dto.state),
    country: text(dto.country),
    latitude: dto.latitude,
    longitude: dto.longitude,
    timezone: dto.timezone,
  };
  for (const key of Object.keys(out) as (keyof FarmProfileData)[]) if (out[key] === undefined) delete out[key];
  return out;
}
