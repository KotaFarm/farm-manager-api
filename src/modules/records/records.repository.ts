import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { DeletionKind } from '../../common/utils/deletions';

/** Data access for the records copy. No rules here. */
@Injectable()
export class RecordsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Records of these kinds deleted after `since`. */
  deletedSince(farmId: string, kinds: DeletionKind[], since: Date) {
    return this.prisma.deletion.findMany({
      where: { farmId, kind: { in: kinds }, deletedAt: { gt: since } },
      select: { kind: true, recordId: true },
    });
  }
}
