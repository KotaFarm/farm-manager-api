import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PhotoSource } from '@prisma/client';
import { rolesWith } from '../../../src/common/auth/permissions';
import type { FarmContext } from '../../../src/common/auth/principal';
import { isReplayed } from '../../../src/common/http/replay';
import type { PrismaService } from '../../../src/prisma/prisma.service';
import type { NotificationsService } from '../../../src/modules/notifications/notifications.service';
import { TasksController } from '../../../src/modules/tasks/tasks.controller';
import { TasksRepository, TASK_INCLUDE, TASK_ORDER, type TaskRecord } from '../../../src/modules/tasks/tasks.repository';
import { DONE_DAYS, NOT_A_DOER, NOT_FOR_YOU, NOT_YOUR_TASK, ONLY_YOURSELF, TasksService, farmDay, nameOf, toTaskView } from '../../../src/modules/tasks/tasks.service';
import { CompleteTaskDto, CreateTaskDto, UpdateTaskDto } from '../../../src/modules/tasks/dto/task.dto';
import { mockPrisma } from '../../helpers/mocks';
import { check } from '../../helpers/validate';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const RAVI = '22222222-2222-4222-8222-222222222222';
const SITA = '33333333-3333-4333-8333-333333333333';

const owner: FarmContext = {
  farmId: 'f1', role: 'owner', permissions: ['field:write', 'field:read', 'setup:write', 'setup:read'],
  principal: { kind: 'member', userId: OWNER_ID, email: 'o@x.y' },
};
const manager = (id = RAVI): FarmContext => ({
  farmId: 'f1', role: 'manager', permissions: ['field:write', 'field:read'], principal: { kind: 'member', userId: id, email: 'm@x.y' },
});

const ravi = { id: RAVI, fullName: 'Ravi Kumar', email: 'ravi@x.y' };
const sita = { id: SITA, fullName: null, email: 'sita@x.y' };

function task(over: Partial<TaskRecord> = {}): TaskRecord {
  return {
    id: 5n, farmId: 'f1', title: 'Fix the drip line', notes: null, dueOn: null, doneOn: null, doneNote: null, doneBy: null, doneAt: null,
    clientId: null, createdBy: OWNER_ID, updatedBy: null, version: 1, createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'), assignees: [{ user: ravi }, { user: sita }],
    enteredBy: { fullName: 'Gagan', email: 'o@x.y' }, finisher: null, photos: [], ...over,
  } as TaskRecord;
}

function make() {
  const repo = {
    list: vi.fn(async () => [task()]),
    members: vi.fn(async (_f: string, _r: string[], ids?: string[]) => (ids ?? [RAVI, SITA]).map((id) => ({ user: id === RAVI ? ravi : sita }))),
    find: vi.fn(async (): Promise<TaskRecord | null> => task()),
    findByClientId: vi.fn(async (): Promise<TaskRecord | null> => null),
    create: vi.fn(async () => task()),
    update: vi.fn(async () => task()),
    complete: vi.fn(async (): Promise<TaskRecord | null> => task({ doneOn: new Date('2026-12-05'), doneBy: RAVI, finisher: ravi })),
    delete: vi.fn(async () => ({})),
  };
  const notifications = { toPeople: vi.fn() };
  const svc = new TasksService(repo as unknown as TasksRepository, notifications as unknown as NotificationsService);
  return { repo, notifications, svc };
}

const PHOTO_URL = 'https://proj.supabase.co/storage/v1/object/public/farm-photos/f1/tasks/a.jpg';

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://proj.supabase.co';
});
afterEach(() => {
  delete process.env.SUPABASE_URL;
});

describe('task views', () => {
  it('names people by name, else the start of their email', () => {
    expect(nameOf(ravi)).toBe('Ravi Kumar');
    expect(nameOf(sita)).toBe('sita');
    expect(nameOf({ id: 'x', fullName: '  ', email: null })).toBe('Unknown');
  });

  it('says who it is for, whether it is mine, and who finished it', () => {
    const open = toTaskView(task(), RAVI);
    expect(open).toMatchObject({ assignees: [{ id: RAVI, name: 'Ravi Kumar' }, { id: SITA, name: 'sita' }], mine: true, done: false, doneByLabel: null, enteredByLabel: 'Gagan' });
    expect(toTaskView(task(), OWNER_ID).mine).toBe(false);
    expect(toTaskView(task()).mine).toBe(false);
    const done = toTaskView(task({ doneOn: new Date('2026-12-05'), finisher: sita }), SITA);
    expect(done).toMatchObject({ done: true, doneByLabel: 'sita' });
  });
});

describe('the farm’s day and overdue', () => {
  it('counts days in India time', () => {
    expect(farmDay(new Date('2026-12-05T19:00:00Z'))).toBe('2026-12-06');
    expect(farmDay(new Date('2026-12-05T18:00:00Z'))).toBe('2026-12-05');
  });

  it('is overdue only while open and past its day', () => {
    const now = new Date('2026-12-06T06:00:00Z');
    expect(toTaskView(task({ dueOn: new Date('2026-12-05') }), RAVI, now).overdue).toBe(true);
    expect(toTaskView(task({ dueOn: new Date('2026-12-06') }), RAVI, now).overdue).toBe(false);
    expect(toTaskView(task({ dueOn: new Date('2026-12-05'), doneOn: new Date('2026-12-05') }), RAVI, now).overdue).toBe(false);
    expect(toTaskView(task(), RAVI, now).overdue).toBe(false);
    expect(typeof toTaskView(task()).overdue).toBe('boolean');
  });

  it('orders open first (soonest day, none last, newest), then done latest first', () => {
    expect(TASK_ORDER).toEqual([
      { doneOn: { sort: 'desc', nulls: 'first' } },
      { dueOn: { sort: 'asc', nulls: 'last' } },
      { createdAt: 'desc' },
      { id: 'desc' },
    ]);
  });
});

describe('TasksService', () => {
  it('gives an Owner every task and who they can give one to', async () => {
    const { repo, svc } = make();
    const now = new Date('2026-12-06T00:00:00Z');
    const out = await svc.list(owner, now);
    expect(repo.list).toHaveBeenCalledWith('f1', new Date(now.getTime() - DONE_DAYS * 86_400_000), undefined);
    expect(repo.members).toHaveBeenCalledWith('f1', rolesWith('field:write'));
    expect(out.assignees).toEqual([{ id: RAVI, name: 'Ravi Kumar' }, { id: SITA, name: 'sita' }]);
    expect(out.data).toHaveLength(1);
  });

  it('gives a Manager only their own tasks and nobody to assign', async () => {
    const { repo, svc } = make();
    const out = await svc.list(manager());
    expect(repo.list).toHaveBeenCalledWith('f1', expect.any(Date), RAVI);
    expect(repo.members).not.toHaveBeenCalled();
    expect(out.assignees).toEqual([]);
    expect(out.data[0].mine).toBe(true);
  });

  it('writes a task for Managers and tells them', async () => {
    const { repo, notifications, svc } = make();
    const out = await svc.create(owner, { title: ' Fix the drip line ', notes: ' ', assigneeIds: [RAVI, SITA], dueOn: '2026-12-10', clientId: 'task-12345' });
    expect(repo.members).toHaveBeenCalledWith('f1', rolesWith('field:write'), [RAVI, SITA]);
    expect(repo.create).toHaveBeenCalledWith({
      farmId: 'f1', title: 'Fix the drip line', notes: undefined, dueOn: new Date('2026-12-10'), clientId: 'task-12345', createdBy: OWNER_ID, assigneeIds: [RAVI, SITA],
    });
    expect(notifications.toPeople).toHaveBeenCalledWith(owner, [RAVI, SITA], expect.objectContaining({ title: 'New task', body: 'Fix the drip line', data: { url: '/owner', kind: 'task', id: '5' } }));
    expect(isReplayed(out)).toBe(false);
  });

  it('keeps notes, leaves the due day out when not given', async () => {
    const { repo, svc } = make();
    await svc.create(owner, { title: 'Weed', notes: ' rows 1-4 ', assigneeIds: [RAVI] });
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ notes: 'rows 1-4', dueOn: undefined, clientId: undefined }));
  });

  it('refuses people who are not Managers or Owners of the farm', async () => {
    const { repo, svc } = make();
    repo.members.mockResolvedValueOnce([{ user: ravi }]);
    await expect(svc.create(owner, { title: 'x', assigneeIds: [RAVI, 'someone-else'] })).rejects.toThrow(NOT_A_DOER);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('answers a retried create with the saved task, never a second one', async () => {
    const { repo, notifications, svc } = make();
    repo.findByClientId.mockResolvedValueOnce(task({ clientId: 'task-12345' }));
    const out = await svc.create(owner, { title: 'x', assigneeIds: [RAVI], clientId: 'task-12345' });
    expect(isReplayed(out)).toBe(true);
    expect(repo.create).not.toHaveBeenCalled();
    expect(notifications.toPeople).not.toHaveBeenCalled();
  });

  it('answers a retry with the saved task even if a person on it is no longer a Manager', async () => {
    const { repo, svc } = make();
    repo.findByClientId.mockResolvedValueOnce(task({ clientId: 'task-12345' }));
    repo.members.mockResolvedValueOnce([]);
    expect(isReplayed(await svc.create(owner, { title: 'x', assigneeIds: [RAVI], clientId: 'task-12345' }))).toBe(true);
  });

  it('answers the other request’s task when two retries race', async () => {
    const { repo, svc } = make();
    repo.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    repo.findByClientId.mockResolvedValueOnce(null).mockResolvedValueOnce(task());
    expect(isReplayed(await svc.create(owner, { title: 'x', assigneeIds: [RAVI], clientId: 'task-12345' }))).toBe(true);
    repo.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'P2002' }));
    repo.findByClientId.mockResolvedValue(null);
    await expect(svc.create(owner, { title: 'x', assigneeIds: [RAVI], clientId: 'task-12345' })).rejects.toThrow('dup');
    repo.create.mockRejectedValueOnce(new Error('down'));
    await expect(svc.create(owner, { title: 'x', assigneeIds: [RAVI] })).rejects.toThrow('down');
  });

  it('changes only what is sent and tells people newly added', async () => {
    const { repo, notifications, svc } = make();
    const third = '44444444-4444-4444-8444-444444444444';
    repo.members.mockResolvedValueOnce([{ user: ravi }, { user: { ...sita, id: third } }]);
    await svc.update(owner, '5', { title: ' New ', notes: null, dueOn: null, assigneeIds: [RAVI, third] });
    expect(repo.update).toHaveBeenCalledWith(5n, { title: 'New', notes: null, dueOn: null, assigneeIds: [RAVI, third], reopen: undefined, updatedBy: OWNER_ID });
    expect(notifications.toPeople).toHaveBeenCalledWith(owner, [third], expect.objectContaining({ title: 'New task' }));
  });

  it('opens a task again, keeps fields not sent, and tells nobody', async () => {
    const { repo, notifications, svc } = make();
    await svc.update(owner, '5', { reopen: true, notes: ' check pump ', dueOn: '2026-12-12' });
    expect(repo.update).toHaveBeenCalledWith(5n, {
      title: undefined, notes: 'check pump', dueOn: new Date('2026-12-12'), assigneeIds: undefined, reopen: true, updatedBy: OWNER_ID,
    });
    expect(repo.members).not.toHaveBeenCalled();
    await svc.update(owner, '5', { assigneeIds: [RAVI] });
    expect(notifications.toPeople).not.toHaveBeenCalled();
    // Adding someone whose role can't do field work is refused.
    repo.members.mockResolvedValueOnce([]);
    await expect(svc.update(owner, '5', { assigneeIds: ['someone-else'] })).rejects.toThrow(NOT_A_DOER);
  });

  it('404s a task of another farm', async () => {
    const { repo, svc } = make();
    repo.find.mockResolvedValue(null);
    await expect(svc.update(owner, '9', {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.remove(owner, '9')).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.complete(manager(), '9', { doneOn: '2026-12-05', photos: [] })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets any one of its people mark it done, with the day, note and photos, and tells the rest', async () => {
    const { repo, notifications, svc } = make();
    const out = await svc.complete(manager(), '5', { doneOn: '2026-12-05', note: ' all fixed ', photos: [{ url: PHOTO_URL, takenAt: '2026-12-05T10:00:00+05:30' }] }, new Date('2026-12-05T12:00:00Z'));
    expect(repo.complete).toHaveBeenCalledWith('f1', 5n, {
      doneOn: new Date('2026-12-05'), doneNote: 'all fixed', doneBy: RAVI,
      photos: [expect.objectContaining({ url: PHOTO_URL, source: PhotoSource.SUPABASE, takenAt: new Date('2026-12-05T04:30:00Z') })],
    });
    expect(out).toMatchObject({ done: true, doneByLabel: 'Ravi Kumar' });
    expect(notifications.toPeople).toHaveBeenCalledWith(manager(), [OWNER_ID, RAVI, SITA], expect.objectContaining({ title: 'Task done', body: 'Fix the drip line · by Ravi Kumar' }));
  });

  it('lets an Owner mark it done too, and copes with no creator or finisher', async () => {
    const { repo, notifications, svc } = make();
    repo.complete.mockResolvedValueOnce(task({ doneOn: new Date('2026-12-05'), createdBy: null, finisher: null }));
    await svc.complete(owner, '5', { doneOn: '2026-12-05', photos: [] });
    expect(repo.complete).toHaveBeenCalledWith('f1', 5n, expect.objectContaining({ doneNote: undefined, photos: [] }));
    expect(notifications.toPeople).toHaveBeenCalledWith(owner, [RAVI, SITA], expect.objectContaining({ body: 'Fix the drip line · by someone' }));
  });

  it('refuses someone it is not for, a day ahead, and photos from elsewhere', async () => {
    const { repo, svc } = make();
    await expect(svc.complete(manager('55555555-5555-4555-8555-555555555555'), '5', { doneOn: '2026-12-05', photos: [] })).rejects.toThrow(NOT_FOR_YOU);
    await expect(svc.complete(manager(), '5', { doneOn: '2026-12-08', photos: [] }, new Date('2026-12-05T12:00:00Z'))).rejects.toBeInstanceOf(BadRequestException);
    // Tomorrow in India is refused at any hour (10:00 IST on Dec 5 = 04:30Z), today is fine.
    await expect(svc.complete(manager(), '5', { doneOn: '2026-12-06', photos: [] }, new Date('2026-12-05T04:30:00Z'))).rejects.toBeInstanceOf(BadRequestException);
    // 00:30 IST on Dec 6 is still Dec 5 in UTC, but Dec 6 is the farm's today.
    expect(farmDay(new Date('2026-12-05T19:00:00Z'))).toBe('2026-12-06');
    await expect(svc.complete(manager(), '5', { doneOn: '2026-12-05', photos: [{ url: 'https://evil.example/a.jpg' }] })).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.complete).not.toHaveBeenCalled();
    await expect(svc.complete(manager('55555555-5555-4555-8555-555555555555'), '5', { doneOn: '2026-12-05', photos: [] })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('answers the done task as it is when it is already done or someone was first', async () => {
    const { repo, notifications, svc } = make();
    repo.find.mockResolvedValueOnce(task({ doneOn: new Date('2026-12-04'), finisher: sita }));
    const already = await svc.complete(manager(), '5', { doneOn: '2026-12-05', photos: [] });
    expect(isReplayed(already)).toBe(true);
    expect(already.doneByLabel).toBe('sita');
    expect(repo.complete).not.toHaveBeenCalled();

    repo.complete.mockResolvedValueOnce(null);
    repo.find.mockResolvedValueOnce(task()).mockResolvedValueOnce(task({ doneOn: new Date('2026-12-05'), finisher: sita }));
    const raced = await svc.complete(manager(), '5', { doneOn: '2026-12-05', photos: [] });
    expect(isReplayed(raced)).toBe(true);
    expect(raced.doneByLabel).toBe('sita');
    expect(notifications.toPeople).not.toHaveBeenCalled();
  });

  it('deletes', async () => {
    const { repo, svc } = make();
    expect(await svc.remove(owner, '5')).toBeUndefined();
    expect(repo.delete).toHaveBeenCalledWith(5n);
  });

  it('lets a Manager write a task for themselves (no one named = the writer), with no push to themselves', async () => {
    const { repo, notifications, svc } = make();
    repo.create.mockResolvedValueOnce(task({ createdBy: RAVI, assignees: [{ user: ravi }] }));
    const out = await svc.create(manager(), { title: 'Order seeds' });
    expect(repo.members).toHaveBeenCalledWith('f1', rolesWith('field:write'), [RAVI]);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ createdBy: RAVI, assigneeIds: [RAVI] }));
    expect(notifications.toPeople).toHaveBeenCalledWith(manager(), [RAVI], expect.objectContaining({ title: 'New task' }));
    expect(out).toMatchObject({ mine: true, canChange: true });
    await svc.create(manager(), { title: 'Order seeds', assigneeIds: [RAVI] });
    expect(repo.create).toHaveBeenCalledTimes(2);
  });

  it('never lets a Manager give a task to someone else', async () => {
    const { repo, svc } = make();
    await expect(svc.create(manager(), { title: 'x', assigneeIds: [SITA] })).rejects.toThrow(ONLY_YOURSELF);
    await expect(svc.create(manager(), { title: 'x', assigneeIds: [RAVI, SITA] })).rejects.toBeInstanceOf(ForbiddenException);
    repo.find.mockResolvedValue(task({ createdBy: RAVI }));
    await expect(svc.update(manager(), '5', { assigneeIds: [SITA] })).rejects.toThrow(ONLY_YOURSELF);
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('lets a Manager change and delete only the tasks they wrote', async () => {
    const { repo, svc } = make();
    await expect(svc.update(manager(), '5', { title: 'y' })).rejects.toThrow(NOT_YOUR_TASK);
    await expect(svc.remove(manager(), '5')).rejects.toThrow(NOT_YOUR_TASK);
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.delete).not.toHaveBeenCalled();
    repo.find.mockResolvedValue(task({ createdBy: RAVI, assignees: [{ user: ravi }] }));
    await svc.update(manager(), '5', { reopen: true, assigneeIds: [RAVI] });
    expect(repo.update).toHaveBeenCalledWith(5n, expect.objectContaining({ reopen: true, updatedBy: RAVI }));
    await svc.remove(manager(), '5');
    expect(repo.delete).toHaveBeenCalledWith(5n);
  });

  it('lets whoever wrote a task mark it done, even when it is not for them', async () => {
    const { repo, svc } = make();
    repo.find.mockResolvedValue(task({ createdBy: SITA, assignees: [{ user: ravi }] }));
    const writer = manager(SITA);
    await svc.complete(writer, '5', { doneOn: '2026-12-05', photos: [{ url: PHOTO_URL }] }, new Date('2026-12-05T12:00:00Z'));
    expect(repo.complete).toHaveBeenCalledWith('f1', 5n, expect.objectContaining({ doneBy: SITA }));
    await expect(svc.complete(manager(OWNER_ID.replace('1111', '9999')), '5', { doneOn: '2026-12-05', photos: [] })).rejects.toThrow(NOT_FOR_YOU);
  });

  it('says who may mark a task done', () => {
    expect(toTaskView(task(), RAVI).canFinish).toBe(true);
    expect(toTaskView(task(), OWNER_ID).canFinish).toBe(true);
    expect(toTaskView(task({ createdBy: null }), 'someone').canFinish).toBe(false);
    expect(toTaskView(task({ createdBy: null }), 'someone', new Date(), true).canFinish).toBe(true);
  });

  it('tells each caller whether they may change a task', async () => {
    const { svc } = make();
    expect((await svc.list(owner)).data[0].canChange).toBe(true);
    expect((await svc.list(manager())).data[0].canChange).toBe(false);
    expect(toTaskView(task({ createdBy: RAVI }), RAVI).canChange).toBe(true);
    expect(toTaskView(task({ createdBy: RAVI })).canChange).toBe(false);
  });
});

describe('TasksRepository', () => {
  function setup() {
    const prisma = mockPrisma();
    return { prisma, repo: new TasksRepository(prisma as unknown as PrismaService) };
  }
  const since = new Date('2026-11-06');

  it('lists open and recently done tasks, all or one person’s', async () => {
    const { prisma, repo } = setup();
    await repo.list('f1', since);
    expect(prisma.task.findMany).toHaveBeenCalledWith({
      where: { farmId: 'f1', OR: [{ doneOn: null }, { doneOn: { gte: since } }] },
      orderBy: TASK_ORDER,
      include: TASK_INCLUDE,
    });
    await repo.list('f1', since, RAVI);
    expect(prisma.task.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { farmId: 'f1', OR: [{ doneOn: null }, { doneOn: { gte: since } }], assignees: { some: { userId: RAVI } } },
    }));
  });

  it('finds members with the roles, optionally only some people', async () => {
    const { prisma, repo } = setup();
    await repo.members('f1', ['owner']);
    expect(prisma.farmMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { farmId: 'f1', role: { in: ['owner'] } } }));
    await repo.members('f1', ['owner'], [RAVI]);
    expect(prisma.farmMembership.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { farmId: 'f1', role: { in: ['owner'] }, userId: { in: [RAVI] } } }));
  });

  it('finds by id within the farm, or by clientId', async () => {
    const { prisma, repo } = setup();
    await repo.find('f1', 5n);
    expect(prisma.task.findFirst).toHaveBeenCalledWith({ where: { id: 5n, farmId: 'f1' }, include: TASK_INCLUDE });
    await repo.findByClientId('f1', 'task-12345');
    expect(prisma.task.findUnique).toHaveBeenCalledWith({ where: { farmId_clientId: { farmId: 'f1', clientId: 'task-12345' } }, include: TASK_INCLUDE });
  });

  it('creates with its people', async () => {
    const { prisma, repo } = setup();
    await repo.create({ farmId: 'f1', title: 'x', createdBy: OWNER_ID, assigneeIds: [RAVI] });
    expect(prisma.task.create).toHaveBeenCalledWith({
      data: { farmId: 'f1', title: 'x', createdBy: OWNER_ID, assignees: { create: [{ userId: RAVI }] } },
      include: TASK_INCLUDE,
    });
  });

  it('updates, replacing people and clearing the done part when reopened', async () => {
    const { prisma, repo } = setup();
    await repo.update(5n, { title: 'y', updatedBy: OWNER_ID });
    expect(prisma.task.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { title: 'y', updatedBy: OWNER_ID, version: { increment: 1 } }, include: TASK_INCLUDE });
    await repo.update(5n, { updatedBy: OWNER_ID, reopen: true, assigneeIds: [SITA] });
    expect(prisma.task.update).toHaveBeenLastCalledWith({
      where: { id: 5n },
      data: {
        updatedBy: OWNER_ID,
        doneOn: null, doneNote: null, doneBy: null, doneAt: null, photos: { deleteMany: {} },
        assignees: { deleteMany: {}, create: [{ userId: SITA }] },
        version: { increment: 1 },
      },
      include: TASK_INCLUDE,
    });
  });

  it('marks done only while open, and takes its photos back when someone was first', async () => {
    const { prisma, repo } = setup();
    prisma.$transaction.mockResolvedValueOnce([{ count: 1 }, { id: 9n }]);
    prisma.task.findFirst.mockResolvedValueOnce(task());
    const data = { doneOn: new Date('2026-12-05'), doneBy: RAVI, photos: [{ url: PHOTO_URL }] };
    expect(await repo.complete('f1', 5n, data)).toEqual(task());
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { id: 5n, farmId: 'f1', doneOn: null },
      data: { doneOn: data.doneOn, doneBy: RAVI, doneAt: expect.any(Date), version: { increment: 1 } },
    });
    expect(prisma.photo.create).toHaveBeenCalledWith({ data: expect.objectContaining({ farmId: 'f1', taskId: 5n, url: PHOTO_URL, sortOrder: 0 }), select: { id: true } });
    expect(prisma.photo.deleteMany).not.toHaveBeenCalled();

    prisma.$transaction.mockResolvedValueOnce([{ count: 0 }, { id: 9n }]);
    expect(await repo.complete('f1', 5n, data)).toBeNull();
    expect(prisma.photo.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [9n] } } });

    prisma.$transaction.mockResolvedValueOnce([{ count: 0 }]);
    expect(await repo.complete('f1', 5n, { ...data, photos: [] })).toBeNull();
    expect(prisma.photo.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('deletes', async () => {
    const { prisma, repo } = setup();
    await repo.delete(5n);
    expect(prisma.task.delete).toHaveBeenCalledWith({ where: { id: 5n } });
  });
});

describe('TasksController', () => {
  it('passes the farm and body through', async () => {
    const svc = { list: vi.fn(), create: vi.fn(), update: vi.fn(), complete: vi.fn(), remove: vi.fn() };
    const c = new TasksController(svc as unknown as TasksService);
    c.list(owner);
    c.create(owner, { title: 'x', assigneeIds: [RAVI] });
    c.update(owner, '5', { reopen: true });
    c.complete(owner, '5', { doneOn: '2026-12-05', photos: [] });
    c.remove(owner, '5');
    expect(svc.list).toHaveBeenCalledWith(owner);
    expect(svc.create).toHaveBeenCalledWith(owner, { title: 'x', assigneeIds: [RAVI] });
    expect(svc.update).toHaveBeenCalledWith(owner, '5', { reopen: true });
    expect(svc.complete).toHaveBeenCalledWith(owner, '5', { doneOn: '2026-12-05', photos: [] });
    expect(svc.remove).toHaveBeenCalledWith(owner, '5');
  });
});

describe('task DTOs', () => {
  it('takes a title, people and an optional day', async () => {
    expect((await check(CreateTaskDto, { title: 'Fix', assigneeIds: [RAVI], dueOn: '2026-12-10', clientId: 'task-12345' })).errors.length).toBe(0);
    expect((await check(CreateTaskDto, { title: 'For me' })).errors.length).toBe(0);
    expect((await check(CreateTaskDto, { title: '', assigneeIds: [] })).errors.length).not.toBe(0);
    expect((await check(CreateTaskDto, { title: 'x', assigneeIds: ['not-a-uuid'] })).errors.length).not.toBe(0);
    expect((await check(CreateTaskDto, { title: 'x', assigneeIds: [RAVI, RAVI] })).errors.length).not.toBe(0);
    expect((await check(CreateTaskDto, { title: 'x', assigneeIds: [RAVI], clientId: 'x' })).errors.length).not.toBe(0);
  });

  it('lets a change clear notes and the day', async () => {
    expect((await check(UpdateTaskDto, { notes: null, dueOn: null, reopen: true })).errors.length).toBe(0);
    expect((await check(UpdateTaskDto, {})).errors.length).toBe(0);
    expect((await check(UpdateTaskDto, { dueOn: 'soon', reopen: 'yes' })).errors.length).not.toBe(0);
  });

  it('needs the done day; photos are checked like any other', async () => {
    expect((await check(CompleteTaskDto, { doneOn: '2026-12-05', note: 'ok', photos: [{ url: PHOTO_URL }] })).errors.length).toBe(0);
    expect((await check(CompleteTaskDto, {})).errors.length).not.toBe(0);
    const noPhoto = await check(CompleteTaskDto, { doneOn: '2026-12-05', photos: [] });
    expect(noPhoto.properties).toEqual(['photos']);
    expect(JSON.stringify(noPhoto.errors)).toContain('Add a photo of the finished work.');
    expect((await check(CompleteTaskDto, { doneOn: '2026-12-05', photos: [] })).properties).toEqual(['photos']);
    expect((await check(CompleteTaskDto, { doneOn: '2026-12-05', photos: [{ url: 'not a url' }] })).errors.length).not.toBe(0);
  });
});
