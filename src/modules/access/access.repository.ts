import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Data access for request authentication. No rules here. */
@Injectable()
export class AccessRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** An active worker on an active farm, or null. */
  findActiveWorker(id: string) {
    return this.prisma.worker.findFirst({
      where: { id, active: true, farm: { isActive: true } },
    });
  }
}
