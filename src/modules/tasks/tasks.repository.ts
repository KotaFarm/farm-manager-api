import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PERSON } from '../../common/utils/audit';
import { photoColumns, type PhotoRow } from '../../common/utils/photos';

const WHO = { select: { id: true, fullName: true, email: true } } as const;

export const TASK_INCLUDE = {
  assignees: { select: { user: WHO }, orderBy: { userId: 'asc' } },
  enteredBy: PERSON,
  finisher: WHO,
  photos: { orderBy: { sortOrder: 'asc' }, select: { url: true, caption: true, takenAt: true } },
} satisfies Prisma.TaskInclude;

/** Open first (done_on null), then by day, then newest. */
export const TASK_ORDER: Prisma.TaskOrderByWithRelationInput[] = [
  { doneOn: { sort: 'desc', nulls: 'first' } },
  { dueOn: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'desc' },
  { id: 'desc' },
];

export type TaskRecord = Prisma.TaskGetPayload<{ include: typeof TASK_INCLUDE }>;

export interface CreateTaskInput {
  farmId: string;
  title: string;
  notes?: string;
  dueOn?: Date;
  clientId?: string;
  createdBy: string;
  assigneeIds: string[];
}

export interface UpdateTaskInput {
  title?: string;
  notes?: string | null;
  dueOn?: Date | null;
  updatedBy: string;
  /** Replace who it is for. */
  assigneeIds?: string[];
  /** Clear the done day, note, who and photos. */
  reopen?: boolean;
}

export interface CompleteTaskInput {
  doneOn: Date;
  doneNote?: string;
  doneBy: string;
  photos: PhotoRow[];
}

/** Data access for tasks. No rules here. */
@Injectable()
export class TasksRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Open tasks and those done on or after `doneSince`: open first (soonest
   * day first, no day last, then newest), then done (latest first). With
   * `userId`, only tasks given to that person.
   */
  list(farmId: string, doneSince: Date, userId?: string) {
    return this.prisma.task.findMany({
      where: {
        farmId,
        OR: [{ doneOn: null }, { doneOn: { gte: doneSince } }],
        ...(userId ? { assignees: { some: { userId } } } : {}),
      },
      orderBy: TASK_ORDER,
      include: TASK_INCLUDE,
    });
  }

  /** Members of the farm with one of these roles (who a task can be given to), by name. */
  members(farmId: string, roles: string[], userIds?: string[]) {
    return this.prisma.farmMembership.findMany({
      where: { farmId, role: { in: roles }, ...(userIds ? { userId: { in: userIds } } : {}) },
      select: { user: WHO },
      orderBy: { createdAt: 'asc' },
    });
  }

  find(farmId: string, id: bigint) {
    return this.prisma.task.findFirst({ where: { id, farmId }, include: TASK_INCLUDE });
  }

  findByClientId(farmId: string, clientId: string) {
    return this.prisma.task.findUnique({ where: { farmId_clientId: { farmId, clientId } }, include: TASK_INCLUDE });
  }

  create({ assigneeIds, ...data }: CreateTaskInput) {
    return this.prisma.task.create({
      data: { ...data, assignees: { create: assigneeIds.map((userId) => ({ userId })) } },
      include: TASK_INCLUDE,
    });
  }

  update(id: bigint, { assigneeIds, reopen, ...data }: UpdateTaskInput) {
    return this.prisma.task.update({
      where: { id },
      data: {
        ...data,
        ...(reopen ? { doneOn: null, doneNote: null, doneBy: null, doneAt: null, photos: { deleteMany: {} } } : {}),
        ...(assigneeIds ? { assignees: { deleteMany: {}, create: assigneeIds.map((userId) => ({ userId })) } } : {}),
        version: { increment: 1 },
      },
      include: TASK_INCLUDE,
    });
  }

  /**
   * Mark it done, only if it is still open (`doneOn: null` in the where), so
   * two people finishing at once can't both write. Answers null when someone
   * else was first.
   */
  async complete(farmId: string, id: bigint, { photos, ...data }: CompleteTaskInput) {
    const [changed, ...added] = await this.prisma.$transaction([
      this.prisma.task.updateMany({
        where: { id, farmId, doneOn: null },
        data: { ...data, doneAt: new Date(), version: { increment: 1 } },
      }),
      ...photos.map((p, i) => this.prisma.photo.create({ data: { farmId, taskId: id, ...photoColumns(p, i) }, select: { id: true } })),
    ]);
    if (changed.count > 0) return this.find(farmId, id);
    // Someone else finished it first: their photos stay, ours go.
    if (added.length) await this.prisma.photo.deleteMany({ where: { id: { in: added.map((p) => p.id) } } });
    return null;
  }

  /** Photos go with it (cascade). */
  delete(id: bigint) {
    return this.prisma.task.delete({ where: { id } });
  }
}
