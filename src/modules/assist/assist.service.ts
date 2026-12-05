import { ForbiddenException, Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { coded, codedStatus } from '../../common/http/api-error';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, monthStartOf } from '../farm-health/farm-health.logic';
import { assistConfig, type AssistConfig } from './assist.config';
import { harvestPhotoEstimateUsd, harvestPhotoRequest, toHarvestPhotoRead, type HarvestPhotoRead, type ImageType } from './assist.logic';
import { AssistRepository } from './assist.repository';
import { tellWorkEstimateUsd, tellWorkRequest, toWorkRead, type WorkRead } from './tell-work.logic';

/** Offset of India time, for "today" in the daily limit. */
const IST_MS = 330 * 60_000;

export const ASSIST_OFF_MESSAGE = 'The form helper is off for this farm.';
export const ASSIST_BUDGET_MESSAGE = 'The form helper is paused until next month. Fill in the form by hand.';
export const ASSIST_DAILY_MESSAGE = 'You have used the form helper a lot today. Fill in the form by hand until tomorrow.';

/**
 * Claude's help on forms: a harvest photo (scale + produce) fills the
 * weight and crop; what someone says about the day's work fills the work
 * form. Nothing is saved but the request's cost: the photo or text goes to
 * Claude and is dropped; the person still checks the form and saves.
 */
@Injectable()
export class AssistService {
  constructor(
    private readonly repo: AssistRepository,
    private readonly claude: ClaudeClient,
  ) {}

  async status(farm: FarmContext): Promise<{ on: boolean }> {
    return { on: (await this.configFor(farm)) !== null };
  }

  async harvestPhoto(farm: FarmContext, image: { data: string; mediaType: ImageType }, now = Date.now()): Promise<HarvestPhotoRead> {
    const [{ cfg, userId }, crops] = await Promise.all([this.allowed(farm, harvestPhotoEstimateUsd, now), this.repo.harvestCrops(farm.farmId)]);
    const choices = crops.map((c) => ({ id: c.id.toString(), name: c.name, localName: c.localName }));
    const msg = await this.claude.ask(harvestPhotoRequest(cfg.model, image, choices));
    await this.repo.saveCall({ farmId: farm.farmId, userId, kind: 'harvest-photo', costUsd: costUsd(msg.model, msg.usage, false) });
    return toHarvestPhotoRead(answerJson(msg), choices);
  }

  /** "Tell the app": what someone said or typed about the day's work fills the work form. Nothing is saved but the cost. */
  async tellWork(farm: FarmContext, text: string, now = Date.now()): Promise<WorkRead> {
    const [{ cfg, userId }, [types, zones, workers]] = await Promise.all([this.allowed(farm, tellWorkEstimateUsd, now), this.repo.workChoices(farm.farmId)]);
    const choices = {
      types: types.map((t) => ({ id: t.id.toString(), name: t.name, localName: t.localName })),
      zones: zones.map((z) => ({ id: z.id.toString(), name: z.name })),
      workers,
    };
    const today = istDay(now).toISOString().slice(0, 10);
    const msg = await this.claude.ask(tellWorkRequest(cfg.model, text, today, choices));
    await this.repo.saveCall({ farmId: farm.farmId, userId, kind: 'tell-work', costUsd: costUsd(msg.model, msg.usage, false) });
    return toWorkRead(answerJson(msg), choices, today);
  }

  /** On for this farm, and within this month's budget and this person's day: else 403 / 429. */
  private async allowed(farm: FarmContext, estimate: (model: string) => number, now: number): Promise<{ cfg: AssistConfig; userId: string }> {
    // @MembersOnly() on the routes: always a member here.
    const userId = (farm.principal as { userId: string }).userId;
    const cfg = await this.configFor(farm);
    if (!cfg) throw coded(ForbiddenException, 'ASSIST_OFF', ASSIST_OFF_MESSAGE);
    const today = istDay(now);
    const [spent, calls] = await Promise.all([
      this.repo.spentSince(monthStartOf(today)),
      this.repo.callsSince(userId, new Date(today.getTime() - IST_MS)),
    ]);
    if (spent + estimate(cfg.model) > cfg.monthlyUsd) throw codedStatus(429, 'ASSIST_LIMIT', ASSIST_BUDGET_MESSAGE);
    if (calls >= cfg.perDay) throw codedStatus(429, 'ASSIST_LIMIT', ASSIST_DAILY_MESSAGE);
    return { cfg, userId };
  }

  /** The settings when this farm has the help on, else null. */
  private async configFor(farm: FarmContext): Promise<AssistConfig | null> {
    const cfg = assistConfig();
    if (!cfg) return null;
    const row = await this.repo.farmSlug(farm.farmId);
    return row && cfg.farms.includes(row.slug.toLowerCase()) ? cfg : null;
  }
}
