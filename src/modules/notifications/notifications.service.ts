import { Injectable } from '@nestjs/common';
import { rolesWith } from '../../common/auth/permissions';
import type { FarmContext } from '../../common/auth/principal';
import { runLater } from './background';
import { sendExpoPush, type PushMessage } from './expo-push';
import { NotificationsRepository, type PushTopic } from './notifications.repository';
import type { PushDeviceDto } from './dto/push-device.dto';

/** What a new harvest's notification is made from (the harvest's API view). */
export interface HarvestNews {
  id: bigint;
  crop: { name: string };
  weightKg: number;
  enteredByLabel: string;
}

/** What a new sale's notification is made from (the sale's API view). */
export interface SaleNews {
  id: bigint;
  amountInr: number;
  quantityKg: number | null;
  crop: { name: string } | null;
  customer: { name: string } | null;
  enteredByLabel: string;
}

/** What an expense's notification is made from (the expense's API view). */
export interface ExpenseNews {
  id: bigint;
  amountInr: number;
  category: string;
  notes: string | null;
  paid: boolean;
  enteredByLabel: string;
  editedByLabel: string | null;
}

export type ExpenseChange = 'added' | 'changed' | 'deleted';

/** Who hears about what: people whose role may add that kind of entry (Owners and Managers). */
const TOPIC_ABILITY = { harvests: 'field:write', sales: 'sales:write', expenses: 'sales:write' } as const;

/** Longest bit of an expense's note put in a notification. */
export const NOTE_CHARS = 60;

/** "1,250" (Indian grouping), up to 2 decimals. */
export function rupees(n: number): string {
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function harvestMessage(h: HarvestNews): Omit<PushMessage, 'to'> {
  return {
    title: 'New harvest',
    body: `${h.crop.name} · ${h.weightKg} kg · by ${h.enteredByLabel}`,
    data: { url: '/harvests', kind: 'harvest', id: String(h.id) },
    sound: 'default',
  };
}

export function saleMessage(s: SaleNews): Omit<PushMessage, 'to'> {
  const what = [s.crop?.name, s.quantityKg === null ? null : `${s.quantityKg} kg`].filter(Boolean).join(' ');
  const parts = [rupees(s.amountInr), what || null, s.customer?.name ?? null, `by ${s.enteredByLabel}`];
  return {
    title: 'New sale',
    body: parts.filter(Boolean).join(' · '),
    data: { url: `/sales?sale=${s.id}`, kind: 'sale', id: String(s.id) },
    sound: 'default',
  };
}

const EXPENSE_TITLE: Record<ExpenseChange, string> = { added: 'New expense', changed: 'Expense changed', deleted: 'Expense deleted' };

/** "₹1,500 · Fuel · Diesel for the pump · to pay · by Gagan" (who only for added / changed). */
export function expenseMessage(e: ExpenseNews, change: ExpenseChange, categoryLabel: (key: string) => string): Omit<PushMessage, 'to'> {
  const text = e.notes?.trim() || null;
  const note = text && text.length > NOTE_CHARS ? `${text.slice(0, NOTE_CHARS - 1)}…` : text;
  const who = change === 'added' ? e.enteredByLabel : change === 'changed' ? (e.editedByLabel ?? e.enteredByLabel) : null;
  const parts = [rupees(e.amountInr), categoryLabel(e.category), note, e.paid ? null : 'to pay', who ? `by ${who}` : null];
  return {
    title: EXPENSE_TITLE[change],
    body: parts.filter(Boolean).join(' · '),
    data: { url: change === 'deleted' ? '/expenses' : `/expenses?expense=${e.id}`, kind: 'expense', id: String(e.id) },
    sound: 'default',
  };
}

/**
 * Push notifications to Owners and Managers when a harvest or sale is
 * added, or an expense is added, changed or deleted. Each phone registers itself (PUT /v1/push-devices) with a switch
 * per topic. Sending happens after the answer is sent and never fails a save.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly repo: NotificationsRepository) {}

  /** Register this phone for the signed-in person, or change its switches. */
  saveDevice(userId: string, dto: PushDeviceDto) {
    return this.repo.upsertDevice({ userId, ...dto });
  }

  /** Idempotent: a phone already gone is fine (204 either way). */
  async removeDevice(userId: string, token: string): Promise<void> {
    await this.repo.deleteDevice(userId, token);
  }

  /** Tell the farm's Owners and Managers (not whoever added it) about a new harvest. */
  newHarvest(ctx: FarmContext, h: HarvestNews): void {
    this.notify(ctx, 'harvests', harvestMessage(h));
  }

  /** Tell the farm's Owners and Managers (not whoever added it) about a new sale. */
  newSale(ctx: FarmContext, s: SaleNews): void {
    this.notify(ctx, 'sales', saleMessage(s));
  }

  /**
   * Tell the farm's Owners and Managers (not whoever did it) that an
   * expense was added, changed or deleted in the app (Gagan, Dec 2026:
   * "notification as soon as an update made in expense"). The daily copy of
   * the expense sheet writes with Prisma and never notifies.
   */
  expenseChanged(ctx: FarmContext, e: ExpenseNews, change: ExpenseChange, categoryLabel: (key: string) => string): void {
    this.notify(ctx, 'expenses', expenseMessage(e, change, categoryLabel));
  }

  /**
   * Tell these people (never the one doing it) about a task: given to them,
   * or done. Their phones' harvest / sales switches don't apply.
   */
  toPeople(ctx: FarmContext, userIds: string[], message: Omit<PushMessage, 'to'>): void {
    const except = ctx.principal.kind === 'member' ? ctx.principal.userId : undefined;
    const who = [...new Set(userIds)].filter((id) => id !== except);
    if (who.length === 0) return;
    runLater(async () => {
      const tokens = await this.repo.tokensOf(who);
      if (tokens.length === 0) return;
      const gone = await sendExpoPush(tokens.map((to) => ({ to, ...message })));
      if (gone.length) await this.repo.deleteTokens(gone);
    });
  }

  private notify(ctx: FarmContext, topic: PushTopic, message: Omit<PushMessage, 'to'>): void {
    const except = ctx.principal.kind === 'member' ? ctx.principal.userId : undefined;
    runLater(async () => {
      const tokens = await this.repo.tokensFor(ctx.farmId, rolesWith(TOPIC_ABILITY[topic]), topic, except);
      if (tokens.length === 0) return;
      const gone = await sendExpoPush(tokens.map((to) => ({ to, ...message })));
      if (gone.length) await this.repo.deleteTokens(gone);
    });
  }
}
