import { Injectable } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PERSON } from '../../common/utils/audit';
import { NOT_VOICE } from '../../common/utils/videos';

export interface FeedFilter {
  farmId: string;
  from: Date;
  to: Date;
  zoneId?: bigint;
  /** Workers only see photos from their own entries. */
  workerId?: string;
}

const WHO = { worker: { select: { name: true } }, enteredBy: PERSON } as const;

/**
 * Only photos the app can show. AppSheet harvests whose photo couldn't be
 * copied keep a Google Drive page link (source GOOGLE_DRIVE): not an image,
 * so it would be a blank tile. Voice notes aren't pictures either (they
 * show on their entry, e.g. the Work log, never in the photo grid).
 */
const SHOWABLE = { source: { not: PhotoSource.GOOGLE_DRIVE }, ...NOT_VOICE } as const;

/** Photos from every kind of entry, newest day first. Prisma calls only. */
@Injectable()
export class PhotoFeedRepository {
  constructor(private readonly prisma: PrismaService) {}

  workPhotos(f: FeedFilter, take: number) {
    return this.prisma.activityPhoto.findMany({
      where: {
        ...SHOWABLE,
        activity: {
          farmId: f.farmId,
          activityDate: { gte: f.from, lte: f.to },
          ...(f.workerId ? { workerId: f.workerId } : {}),
          ...(f.zoneId ? { lines: { some: { zoneId: f.zoneId } } } : {}),
        },
      },
      orderBy: [{ activity: { activityDate: 'desc' } }, { id: 'desc' }],
      take,
      select: {
        id: true, url: true, caption: true, createdAt: true, takenAt: true, latitude: true, longitude: true,
        activity: {
          select: {
            id: true, activityDate: true, description: true, ...WHO,
            lines: { orderBy: { sortOrder: 'asc' }, select: { zone: { select: { name: true } }, activityType: { select: { name: true } } } },
          },
        },
      },
    });
  }

  harvestPhotos(f: FeedFilter, take: number) {
    return this.prisma.harvestPhoto.findMany({
      where: {
        ...SHOWABLE,
        harvest: {
          farmId: f.farmId,
          harvestDate: { gte: f.from, lte: f.to },
          ...(f.workerId ? { workerId: f.workerId } : {}),
        },
      },
      orderBy: [{ harvest: { harvestDate: 'desc' } }, { id: 'desc' }],
      take,
      select: {
        id: true, url: true, caption: true, createdAt: true, takenAt: true, latitude: true, longitude: true,
        harvest: { select: { id: true, harvestDate: true, notes: true, weightKg: true, crop: { select: { name: true } }, ...WHO } },
      },
    });
  }

  /** Planting and tree-check photos (the shared photos table). */
  recordPhotos(f: FeedFilter, take: number, kinds: { planting: boolean; tree: boolean }) {
    const mine = f.workerId ? { workerId: f.workerId } : {};
    const or = [
      ...(kinds.planting ? [{ planting: { sowDate: { gte: f.from, lte: f.to }, ...mine, ...(f.zoneId ? { zoneId: f.zoneId } : {}) } }] : []),
      ...(kinds.tree ? [{ treeCheck: { checkDate: { gte: f.from, lte: f.to }, ...mine, ...(f.zoneId ? { tree: { zoneId: f.zoneId } } : {}) } }] : []),
    ];
    return this.prisma.photo.findMany({
      where: { farmId: f.farmId, ...SHOWABLE, OR: or },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
      select: {
        id: true, url: true, caption: true, createdAt: true, takenAt: true, latitude: true, longitude: true,
        planting: { select: { id: true, sowDate: true, notes: true, crop: { select: { name: true } }, zone: { select: { name: true } }, ...WHO } },
        treeCheck: { select: { id: true, checkDate: true, notes: true, tree: { select: { tag: true, crop: { select: { name: true } } } }, ...WHO } },
      },
    });
  }
}
