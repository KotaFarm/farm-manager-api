import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export type PushTopic = 'harvests' | 'sales' | 'expenses';

export interface PushDeviceInput {
  userId: string;
  token: string;
  platform: string;
  harvests?: boolean;
  sales?: boolean;
  expenses?: boolean;
}

const DEVICE_SELECT = { token: true, harvests: true, sales: true, expenses: true } as const;

/** Prisma calls for push_devices. No rules here. */
@Injectable()
export class NotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Add this phone or update it (a phone that changed hands moves to the new person; a worker who had it stops getting their weekly message). */
  async upsertDevice(d: PushDeviceInput) {
    await this.prisma.workerPushDevice.deleteMany({ where: { token: d.token } });
    return this.prisma.pushDevice.upsert({
      where: { token: d.token },
      create: {
        userId: d.userId,
        token: d.token,
        platform: d.platform,
        harvests: d.harvests ?? true,
        sales: d.sales ?? true,
        expenses: d.expenses ?? true,
      },
      update: { userId: d.userId, platform: d.platform, harvests: d.harvests, sales: d.sales, expenses: d.expenses },
      select: DEVICE_SELECT,
    });
  }

  /** Forget this person's phone. */
  deleteDevice(userId: string, token: string) {
    return this.prisma.pushDevice.deleteMany({ where: { userId, token } });
  }

  /** Forget phones Expo says no longer have the app. */
  deleteTokens(tokens: string[]) {
    return this.prisma.pushDevice.deleteMany({ where: { token: { in: tokens } } });
  }

  /**
   * Tokens of the farm's members with one of these roles who have this topic
   * switched on, leaving out one person (who made the entry). One query.
   */
  async tokensFor(farmId: string, roles: string[], topic: PushTopic, except?: string): Promise<string[]> {
    const rows = await this.prisma.pushDevice.findMany({
      where: {
        [topic]: true,
        ...(except ? { userId: { not: except } } : {}),
        user: { memberships: { some: { farmId, role: { in: roles } } } },
      },
      select: { token: true },
    });
    return rows.map((r) => r.token);
  }

  /** Every phone of these people (task news has no switch: it is for them by name). One query. */
  async tokensOf(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const rows = await this.prisma.pushDevice.findMany({ where: { userId: { in: userIds } }, select: { token: true } });
    return rows.map((r) => r.token);
  }
}
