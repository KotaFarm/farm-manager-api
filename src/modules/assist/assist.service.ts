import { ForbiddenException, Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { coded, codedStatus } from '../../common/http/api-error';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, monthStartOf } from '../farm-health/farm-health.logic';
import { assistConfig, type AssistConfig } from './assist.config';
import { harvestPhotoEstimateUsd, harvestPhotoRequest, toHarvestPhotoRead, type HarvestPhotoRead, type ImageType } from './assist.logic';
import { AssistRepository } from './assist.repository';

/** Offset of India time, for "today" in the daily limit. */
const IST_MS = 330 * 60_000;

export const ASSIST_OFF_MESSAGE = 'Reading photos is off for this farm.';
export const ASSIST_BUDGET_MESSAGE = 'Reading photos is paused until next month. Fill in the form by hand.';
export const ASSIST_DAILY_MESSAGE = 'You have read a lot of photos today. Fill in the form by hand until tomorrow.';

/**
 * Claude's help on forms. Today: a harvest photo (scale + produce) fills
 * the weight and crop. Nothing is saved but the request's cost: the photo
 * goes to Claude and is dropped; the person still checks the form and saves.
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
    // @MembersOnly() on the route: always a member here.
    const userId = (farm.principal as { userId: string }).userId;
    const cfg = await this.configFor(farm);
    if (!cfg) throw coded(ForbiddenException, 'ASSIST_OFF', ASSIST_OFF_MESSAGE);

    const today = istDay(now);
    const est = harvestPhotoEstimateUsd(cfg.model);
    const [spent, calls, crops] = await Promise.all([
      this.repo.spentSince(monthStartOf(today)),
      this.repo.callsSince(userId, new Date(today.getTime() - IST_MS)),
      this.repo.harvestCrops(farm.farmId),
    ]);
    if (spent + est > cfg.monthlyUsd) throw codedStatus(429, 'ASSIST_LIMIT', ASSIST_BUDGET_MESSAGE);
    if (calls >= cfg.perDay) throw codedStatus(429, 'ASSIST_LIMIT', ASSIST_DAILY_MESSAGE);

    const choices = crops.map((c) => ({ id: c.id.toString(), name: c.name, localName: c.localName }));
    const msg = await this.claude.ask(harvestPhotoRequest(cfg.model, image, choices));
    await this.repo.saveCall({ farmId: farm.farmId, userId, kind: 'harvest-photo', costUsd: costUsd(msg.model, msg.usage, false) });
    return toHarvestPhotoRead(answerJson(msg), choices);
  }

  /** The settings when this farm has the help on, else null. */
  private async configFor(farm: FarmContext): Promise<AssistConfig | null> {
    const cfg = assistConfig();
    if (!cfg) return null;
    const row = await this.repo.farmSlug(farm.farmId);
    return row && cfg.farms.includes(row.slug.toLowerCase()) ? cfg : null;
  }
}
