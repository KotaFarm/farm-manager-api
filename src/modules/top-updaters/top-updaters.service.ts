import { ForbiddenException, Injectable } from '@nestjs/common';
import { rolesWith } from '../../common/auth/permissions';
import type { FarmContext } from '../../common/auth/principal';
import { coded } from '../../common/http/api-error';
import { sendExpoPush, type PushMessage } from '../notifications/expo-push';
import { nameOf } from '../tasks/tasks.service';
import type { WorkerPushDto } from './dto/worker-push.dto';
import { cheerMessage, lastWeek, toBoard, winners, type CountRow, type Racer, type Star } from './top-updaters.logic';
import { TopUpdatersRepository } from './top-updaters.repository';

export const WORKERS_ONLY_MESSAGE = 'Only worker logins get the weekly message here.';
/** Where a tapped weekly message opens: the worker home, which shows the week with 🔊. */
export const CHEER_URL = '/home';

/**
 * Members in the race: their role adds field work (`field:write`) but
 * doesn't run the farm (`setup:write`): Managers. Owners are never in it.
 * Found by ability, never by role name.
 */
export function racingRoles(): string[] {
  const runs = rolesWith('setup:write');
  return rolesWith('field:write').filter((r) => !runs.includes(r));
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** One person's own week from the counted rows (null when they saved nothing). */
function weekOf(rows: CountRow[], who: string): Pick<Star, 'total' | 'counts'> | null {
  const [star] = toBoard(rows, [{ who, id: who, name: '', kind: 'worker' }]);
  return star ? { total: star.total, counts: star.counts } : null;
}

/**
 * Last week's top updaters (India time, Monday to Sunday): one trophy for
 * workers and one for Managers, for whoever saved the most entries (see
 * the repository for what counts). `me` is the caller's own trophy (null
 * when they didn't win) and `mine` their own week (null with no entries).
 * Gagan, Dec 2026: "no competition": only the winner hears about it, so
 * who won (`workers`, `managers`) goes only to people who run the farm
 * (`setup:write`), everyone else gets empty lists, and there is no
 * ranking of the rest.
 *
 * Also the Monday "your week" message to each worker's phone (`cheer`):
 * about their own week only, never a comparison.
 */
@Injectable()
export class TopUpdatersService {
  constructor(private readonly repo: TopUpdatersRepository) {}

  async lastWeek(ctx: FarmContext, now = new Date()) {
    const week = lastWeek(now.getTime());
    const rows = await this.repo.counts(ctx.farmId, week.from, week.to, week.savedBefore);
    const workerIds = new Set<string>();
    const userIds = new Set<string>();
    for (const r of rows) (r.who.startsWith('w:') ? workerIds : userIds).add(r.who.slice(2));
    const [workers, members] = await Promise.all([
      workerIds.size ? this.repo.workers(ctx.farmId, [...workerIds]) : [],
      userIds.size ? this.repo.members(ctx.farmId, [...userIds], racingRoles()) : [],
    ]);
    const racers: Racer[] = [
      ...workers.map((w): Racer => ({ who: `w:${w.id}`, id: w.id, name: w.name, kind: 'worker' })),
      ...members.map((m): Racer => ({ who: `m:${m.user.id}`, id: m.user.id, name: nameOf(m.user), kind: 'manager' })),
    ];
    const board = toBoard(rows, racers);
    const top = { workers: winners(board, 'worker'), managers: winners(board, 'manager') };
    const p = ctx.principal;
    const myId = p.kind === 'worker' ? p.workerId : p.userId;
    const me: Star | null = [...top.workers, ...top.managers].find((s) => s.id === myId) ?? null;
    const runsFarm = ctx.permissions.includes('setup:write');
    return {
      from: day(week.from),
      to: day(week.to),
      workers: runsFarm ? top.workers : [],
      managers: runsFarm ? top.managers : [],
      me,
      mine: weekOf(rows, `${p.kind === 'worker' ? 'w' : 'm'}:${myId}`),
    };
  }

  /** A worker registers this phone for the weekly message (members use /push-devices). */
  async saveDevice(ctx: FarmContext, dto: WorkerPushDto) {
    const p = ctx.principal;
    if (p.kind !== 'worker') throw coded(ForbiddenException, 'WORKERS_ONLY', WORKERS_ONLY_MESSAGE);
    return this.repo.saveDevice({ workerId: p.workerId, farmId: ctx.farmId, token: dto.token, platform: dto.platform });
  }

  /** Sign-out: stop the weekly message to this phone. */
  async removeDevice(ctx: FarmContext, token: string): Promise<void> {
    const p = ctx.principal;
    if (p.kind !== 'worker') throw coded(ForbiddenException, 'WORKERS_ONLY', WORKERS_ONLY_MESSAGE);
    await this.repo.deleteDevice(p.workerId, token);
  }

  /**
   * Monday (Vercel cron): each worker's phone not yet sent this week's
   * message gets "शाबाश Raju! …" with their own last week, counted the same
   * way as the trophy (one query per farm). A week with no entries sends
   * nothing (no nagging). Every phone looked at is marked, so a second run
   * the same week sends nothing; phones Expo says are gone are forgotten.
   */
  async cheer(now = new Date()) {
    const week = lastWeek(now.getTime());
    const devices = await this.repo.devicesToCheer(week.from);
    const farms = [...new Set(devices.map((d) => d.farmId))];
    const counts = new Map(await Promise.all(farms.map(async (f) => [f, await this.repo.counts(f, week.from, week.to, week.savedBefore)] as const)));
    const messages: PushMessage[] = [];
    for (const d of devices) {
      const mine = weekOf(counts.get(d.farmId) as CountRow[], `w:${d.workerId}`);
      if (mine) messages.push({ to: d.token, ...cheerMessage(d.worker.name, mine), data: { url: CHEER_URL }, sound: 'default' });
    }
    const gone = messages.length ? await sendExpoPush(messages) : [];
    if (devices.length) await this.repo.markCheered(devices.map((d) => d.id), week.from);
    if (gone.length) await this.repo.deleteTokens(gone);
    return { week: day(week.from), phones: devices.length, sent: messages.length - gone.length };
  }
}
