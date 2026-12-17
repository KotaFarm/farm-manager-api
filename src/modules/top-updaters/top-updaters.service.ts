import { Injectable } from '@nestjs/common';
import { rolesWith } from '../../common/auth/permissions';
import type { FarmContext } from '../../common/auth/principal';
import { nameOf } from '../tasks/tasks.service';
import { lastWeek, toBoard, winners, type Racer, type Star } from './top-updaters.logic';
import { TopUpdatersRepository } from './top-updaters.repository';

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

/**
 * Last week's top updaters (India time, Monday to Sunday): one trophy for
 * workers and one for Managers, for whoever saved the most entries (see
 * the repository for what counts). `me` is the caller's own trophy (null
 * when they didn't win). Gagan, Dec 2026: "no competition": only the
 * winner hears about it, so who won (`workers`, `managers`) goes only to
 * people who run the farm (`setup:write`), everyone else gets empty
 * lists, and there is no ranking of the rest.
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
      ...workers.map(
        (w): Racer => ({
          who: `w:${w.id}`,
          id: w.id,
          name: w.name,
          kind: 'worker',
        }),
      ),
      ...members.map(
        (m): Racer => ({
          who: `m:${m.user.id}`,
          id: m.user.id,
          name: nameOf(m.user),
          kind: 'manager',
        }),
      ),
    ];
    const board = toBoard(rows, racers);
    const top = {
      workers: winners(board, 'worker'),
      managers: winners(board, 'manager'),
    };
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
    };
  }
}
