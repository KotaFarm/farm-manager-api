import { Injectable } from '@nestjs/common';
import { OWNER } from '../../common/auth/permissions';
import { PrismaService } from '../../prisma/prisma.service';

/** What the farm profile screen shows (and nothing private). */
export const FARM_PROFILE_SELECT = {
  id: true,
  name: true,
  slug: true,
  timezone: true,
  area: true,
  areaUnit: true,
  place: true,
  state: true,
  country: true,
  latitude: true,
  longitude: true,
  createdAt: true,
} as const;

export interface FarmProfileData {
  area?: number | null;
  areaUnit?: string | null;
  place?: string | null;
  state?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  timezone?: string;
}

export interface NewFarm {
  userId: string;
  email?: string;
  name: string;
  slug: string;
  profile: FarmProfileData;
  fields: string[];
  crops: string[];
  workTypes: ReadonlyArray<{ name: string; localName: string; icon: string }>;
}

/** Data access for setting up farms. No rules here. */
@Injectable()
export class FarmSetupRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Farms this person set up in the app (inactive ones count too). */
  countCreatedBy(userId: string) {
    return this.prisma.farm.count({ where: { createdById: userId } });
  }

  /** Slugs equal to base or starting with "base-". */
  async slugsLike(base: string): Promise<string[]> {
    const rows = await this.prisma.farm.findMany({
      where: { OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }] },
      select: { slug: true },
    });
    return rows.map((r) => r.slug);
  }

  /**
   * One transaction: the person's profile (so the membership has its
   * parent), then the farm with its Owner, starter work types, fields and crops.
   */
  async createFarm(f: NewFarm) {
    const [, farm] = await this.prisma.$transaction([
      this.prisma.profile.upsert({
        where: { id: f.userId },
        update: {},
        create: { id: f.userId, email: f.email },
      }),
      this.prisma.farm.create({
        data: {
          name: f.name,
          slug: f.slug,
          ...f.profile,
          createdById: f.userId,
          memberships: { create: { userId: f.userId, role: OWNER } },
          activityTypes: { createMany: { data: f.workTypes.map((t, i) => ({ ...t, sortOrder: i })) } },
          zones: { createMany: { data: f.fields.map((name, i) => ({ name, sortOrder: i })) } },
          crops: { createMany: { data: f.crops.map((name) => ({ name })) } },
        },
        select: { id: true, name: true, slug: true },
      }),
    ]);
    return farm;
  }

  findProfile(farmId: string) {
    return this.prisma.farm.findUnique({ where: { id: farmId }, select: FARM_PROFILE_SELECT });
  }

  updateProfile(farmId: string, data: FarmProfileData & { name?: string }) {
    return this.prisma.farm.update({ where: { id: farmId }, data, select: FARM_PROFILE_SELECT });
  }
}
