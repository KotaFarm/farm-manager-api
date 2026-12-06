import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { rolesWith } from '../../common/auth/permissions';
import type { FarmContext } from '../../common/auth/principal';
import { personLabel } from '../../common/utils/audit';
import { isUniqueViolation } from '../../common/utils/prisma-errors';
import { replayed } from '../../common/http/replay';
import { ownFarmPhotos } from '../../common/utils/photos';
import { NotificationsService } from '../notifications/notifications.service';
import { TasksRepository, type TaskRecord } from './tasks.repository';
import type { CompleteTaskDto, CreateTaskDto, UpdateTaskDto } from './dto/task.dto';

/** Done tasks stay on the list this many days. */
export const DONE_DAYS = 30;
const DAY_MS = 86_400_000;

/** Who a task can be given to: people whose role adds field work (Managers, Owners). */
const DOER = 'field:write' as const;
/** Who writes, changes and deletes tasks and sees everyone's (Owners). */
const ASSIGNER = 'setup:write' as const;

export const NOT_FOR_YOU = 'This task is for someone else.';
export const NOT_A_DOER = 'Tasks can be given only to Managers and Owners of this farm.';
export const ONLY_YOURSELF = 'You can add tasks only for yourself. Ask an Owner to give a task to someone else.';
export const NOT_YOUR_TASK = 'Only an Owner can change a task they gave you.';

type Who = { id: string; fullName: string | null; email: string | null };

/** "Gagan Mani", else the part of the email before @. */
export function nameOf(p: Who): string {
  return p.fullName?.trim() || p.email?.split('@')[0] || 'Unknown';
}

/** Today's date in India ("2026-12-06"): the farm's day, whatever the server's clock zone. */
export function farmDay(now: Date): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function toTaskView(t: TaskRecord, me?: string, now = new Date(), owner = false) {
  const mine = !!me && t.assignees.some((a) => a.user.id === me);
  const canChange = owner || (!!me && t.createdBy === me);
  return {
    id: t.id,
    title: t.title,
    notes: t.notes,
    dueOn: t.dueOn,
    /** Still open and its day has passed (India time). */
    overdue: t.doneOn === null && t.dueOn !== null && t.dueOn.toISOString().slice(0, 10) < farmDay(now),
    assignees: t.assignees.map((a) => ({ id: a.user.id, name: nameOf(a.user) })),
    /** The caller is one of the people it is for. */
    mine,
    /** The caller may change, open again or delete it: an Owner, or whoever wrote it. */
    canChange,
    /** The caller may mark it done: one of its people, whoever wrote it, or an Owner. */
    canFinish: mine || canChange,
    done: t.doneOn !== null,
    doneOn: t.doneOn,
    doneNote: t.doneNote,
    doneAt: t.doneAt,
    doneByLabel: t.finisher ? nameOf(t.finisher) : null,
    photos: t.photos,
    clientId: t.clientId,
    enteredByLabel: personLabel(t.enteredBy),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    version: t.version,
  };
}

/** Members only (the controller says so), so the caller always has a user id. */
function me(ctx: FarmContext): string {
  return (ctx.principal as { userId: string }).userId;
}

/** Owners: give tasks to anyone, change any task, see them all. */
function isOwner(ctx: FarmContext): boolean {
  return ctx.permissions.includes(ASSIGNER);
}

function view(ctx: FarmContext, t: TaskRecord) {
  return toTaskView(t, me(ctx), new Date(), isOwner(ctx));
}

/**
 * Tasks: an Owner gives work to one or more Managers; any one of them marks
 * it done with the day and a photo, and then it is done for everyone. A
 * Manager can also write a task for themselves (a to-do the Owners see too)
 * and change or delete the tasks they wrote.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly repo: TasksRepository,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Open tasks and those done in the last `DONE_DAYS`, in the order the
   * app shows them (open first, soonest day first; then done, latest
   * first). Owners see every task and get who they can give one to;
   * others see only theirs.
   */
  async list(ctx: FarmContext, now = new Date()) {
    const assigns = isOwner(ctx);
    const since = new Date(now.getTime() - DONE_DAYS * DAY_MS);
    const [rows, members] = await Promise.all([
      this.repo.list(ctx.farmId, since, assigns ? undefined : me(ctx)),
      assigns ? this.repo.members(ctx.farmId, rolesWith(DOER)) : [],
    ]);
    return {
      data: rows.map((t) => toTaskView(t, me(ctx), now, assigns)),
      assignees: members.map((m) => ({ id: m.user.id, name: nameOf(m.user) })),
    };
  }

  /**
   * Write a task. No one named: it is for the writer. Not an Owner: only
   * for themselves. Safe to retry with the same clientId.
   */
  async create(ctx: FarmContext, dto: CreateTaskDto) {
    const assigneeIds = dto.assigneeIds ?? [me(ctx)];
    this.assertMayAssign(ctx, assigneeIds);
    const [existing, doers] = await Promise.all([
      dto.clientId ? this.repo.findByClientId(ctx.farmId, dto.clientId) : null,
      this.allDoers(ctx.farmId, assigneeIds),
    ]);
    // A retry answers the saved task even if someone's role changed since.
    if (existing) return replayed(view(ctx, existing));
    if (!doers) throw new BadRequestException(NOT_A_DOER);
    try {
      const created = await this.repo.create({
        farmId: ctx.farmId,
        title: dto.title.trim(),
        notes: dto.notes?.trim() || undefined,
        dueOn: dto.dueOn ? new Date(dto.dueOn) : undefined,
        clientId: dto.clientId,
        createdBy: me(ctx),
        assigneeIds,
      });
      this.notifications.toPeople(ctx, assigneeIds, {
        title: 'New task',
        body: created.title,
        data: { url: '/owner', kind: 'task', id: String(created.id) },
        sound: 'default',
      });
      return view(ctx, created);
    } catch (e) {
      if (dto.clientId && isUniqueViolation(e)) {
        const again = await this.repo.findByClientId(ctx.farmId, dto.clientId);
        if (again) return replayed(view(ctx, again));
      }
      throw e;
    }
  }

  /** Change the words, the day, who it is for, or open it again (Owners, or whoever wrote it). */
  async update(ctx: FarmContext, id: string, dto: UpdateTaskDto) {
    if (dto.assigneeIds) this.assertMayAssign(ctx, dto.assigneeIds);
    const [task] = await Promise.all([
      this.findOrThrow(ctx.farmId, id),
      dto.assigneeIds ? this.checkAssignees(ctx.farmId, dto.assigneeIds) : null,
    ]);
    this.assertMayChange(ctx, task);
    const updated = await this.repo.update(task.id, {
      title: dto.title?.trim(),
      notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
      dueOn: dto.dueOn === undefined ? undefined : dto.dueOn === null ? null : new Date(dto.dueOn),
      assigneeIds: dto.assigneeIds,
      reopen: dto.reopen,
      updatedBy: me(ctx),
    });
    const before = new Set(task.assignees.map((a) => a.user.id));
    const added = (dto.assigneeIds ?? []).filter((u) => !before.has(u));
    if (added.length) {
      this.notifications.toPeople(ctx, added, {
        title: 'New task',
        body: updated.title,
        data: { url: '/owner', kind: 'task', id: String(updated.id) },
        sound: 'default',
      });
    }
    return view(ctx, updated);
  }

  /**
   * Mark it done: any one of the people it is for, whoever wrote it, or an Owner (`canFinish`); the
   * first one counts. Done already (a retry, or someone else was first):
   * answers the task as it is, so a phone's waiting entry never gets stuck.
   */
  async complete(ctx: FarmContext, id: string, dto: CompleteTaskDto, now = new Date()) {
    const task = await this.findOrThrow(ctx.farmId, id);
    if (!view(ctx, task).canFinish) throw new ForbiddenException(NOT_FOR_YOU);
    if (task.doneOn) return replayed(view(ctx, task));
    const doneOn = new Date(dto.doneOn);
    // Compare farm days: "now + 24 h" let tomorrow through for most of the India day.
    if (doneOn.toISOString().slice(0, 10) > farmDay(now)) throw new BadRequestException('The done day can’t be after today.');
    const done = await this.repo.complete(ctx.farmId, task.id, {
      doneOn,
      doneNote: dto.note?.trim() || undefined,
      doneBy: me(ctx),
      photos: ownFarmPhotos(ctx.farmId, dto.photos),
    });
    if (!done) return replayed(view(ctx, await this.findOrThrow(ctx.farmId, id)));
    const who = done.finisher ? nameOf(done.finisher) : 'someone';
    this.notifications.toPeople(
      ctx,
      [...(done.createdBy ? [done.createdBy] : []), ...done.assignees.map((a) => a.user.id)],
      { title: 'Task done', body: `${done.title} · by ${who}`, data: { url: '/owner', kind: 'task', id: String(done.id) }, sound: 'default' },
    );
    return view(ctx, done);
  }

  async remove(ctx: FarmContext, id: string): Promise<void> {
    const task = await this.findOrThrow(ctx.farmId, id);
    this.assertMayChange(ctx, task);
    await this.repo.delete(task.id);
  }

  /** Not an Owner: a task can be only for themselves. */
  private assertMayAssign(ctx: FarmContext, userIds: string[]): void {
    if (!isOwner(ctx) && userIds.some((u) => u !== me(ctx))) throw new ForbiddenException(ONLY_YOURSELF);
  }

  /** Not an Owner: only the tasks they wrote. */
  private assertMayChange(ctx: FarmContext, task: TaskRecord): void {
    if (!isOwner(ctx) && task.createdBy !== me(ctx)) throw new ForbiddenException(NOT_YOUR_TASK);
  }

  private async findOrThrow(farmId: string, id: string) {
    const task = await this.repo.find(farmId, BigInt(id));
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  /** Everyone named must be a member of this farm whose role adds field work. */
  private async checkAssignees(farmId: string, userIds: string[]): Promise<void> {
    if (!(await this.allDoers(farmId, userIds))) throw new BadRequestException(NOT_A_DOER);
  }

  /** Every one of them is a member of this farm whose role may do field work. */
  private async allDoers(farmId: string, userIds: string[]): Promise<boolean> {
    const found = await this.repo.members(farmId, rolesWith(DOER), userIds);
    return found.length === new Set(userIds).size;
  }
}
