import { ForbiddenException, Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { coded, codedStatus } from '../../common/http/api-error';
import { AiSpend } from '../../common/ai/ai-spend';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, monthStartOf } from '../farm-health/farm-health.logic';
import { assistConfig, type AssistConfig } from './assist.config';
import { harvestPhotoEstimateUsd, harvestPhotoRequest, toHarvestPhotoRead, type HarvestPhotoRead, type ImageType } from './assist.logic';
import { AssistRepository } from './assist.repository';
import { cropHindiEstimateUsd, cropHindiRequest, toCropHindi, type CropHindi, type CropHindiAsk } from './crop-hindi.logic';
import { toZoneHindi, zoneHindiEstimateUsd, zoneHindiRequest } from './zone-hindi.logic';
import { tellWorkEstimateUsd, tellWorkRequest, toWorkRead, type WorkRead } from './tell-work.logic';

/** Offset of India time, for "today" in the daily limit. */
const IST_MS = 330 * 60_000;
const MINUTE = 60_000;

export const ASSIST_OFF_MESSAGE = 'The form helper is off for this farm.';
export const ASSIST_BUDGET_MESSAGE = 'The form helper is paused until next month. Fill in the form by hand.';
export const ASSIST_DAILY_MESSAGE = 'You have used the form helper a lot today. Fill in the form by hand until tomorrow.';
export const ASSIST_MINUTE_MESSAGE = 'Too many at once. Wait a minute and try again.';
export const ASSIST_FARM_DAILY_MESSAGE = 'Your farm has used the form helper a lot today. Fill in the form by hand until tomorrow.';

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
    private readonly ai: AiSpend,
  ) {}

  async status(farm: FarmContext): Promise<{ on: boolean }> {
    return { on: (await this.configFor(farm)) !== null };
  }

  async harvestPhoto(farm: FarmContext, image: { data: string; mediaType: ImageType }, now = Date.now()): Promise<HarvestPhotoRead> {
    const cfg = await this.configFor(farm);
    const [call, crops] = await Promise.all([this.allowed(farm, cfg, 'harvest-photo', harvestPhotoEstimateUsd, now), this.repo.harvestCrops(farm.farmId)]);
    const choices = crops.map((c) => ({ id: c.id.toString(), name: c.name, localName: c.localName }));
    const msg = await this.ask(call, harvestPhotoRequest(call.cfg.model, image, choices));
    return toHarvestPhotoRead(answerJson(msg), choices);
  }

  /** "Tell the app": what someone said or typed about the day's work fills the work form. Nothing is saved but the cost. */
  async tellWork(farm: FarmContext, text: string, now = Date.now()): Promise<WorkRead> {
    const cfg = await this.configFor(farm);
    const [call, [types, zones, workers]] = await Promise.all([this.allowed(farm, cfg, 'tell-work', tellWorkEstimateUsd, now), this.repo.workChoices(farm.farmId)]);
    const choices = {
      types: types.map((t) => ({ id: t.id.toString(), name: t.name, localName: t.localName })),
      zones: zones.map((z) => ({ id: z.id.toString(), name: z.name })),
      workers,
    };
    const today = istDay(now).toISOString().slice(0, 10);
    const msg = await this.ask(call, tellWorkRequest(call.cfg.model, text, today, choices));
    return toWorkRead(answerJson(msg), choices, today);
  }

  /**
   * Hindi for a crop added or changed in English: its name and/or public
   * description (only what `ask` names). Same switch and limits as the
   * other help (403 / 429 when off or over a limit); the caller saves the
   * crop without Hindi then.
   */
  async cropHindi(farm: FarmContext, ask: CropHindiAsk, now = Date.now()): Promise<CropHindi> {
    const cfg = await this.configFor(farm);
    const call = await this.allowed(farm, cfg, 'crop-hindi', cropHindiEstimateUsd, now);
    const msg = await this.ask(call, cropHindiRequest(call.cfg.model, ask));
    return toCropHindi(answerJson(msg), ask);
  }

  /**
   * Hindi names for zones (fields) named in English, one per name, in
   * order (null where Claude gave none). Same switch and limits as the
   * other help; the caller saves the zones without Hindi when it refuses.
   */
  async zoneHindi(farm: FarmContext, names: string[], now = Date.now()): Promise<(string | null)[]> {
    const cfg = await this.configFor(farm);
    const call = await this.allowed(farm, cfg, 'zone-hindi', (model) => zoneHindiEstimateUsd(model, names.length), now);
    const msg = await this.ask(call, zoneHindiRequest(call.cfg.model, names));
    return toZoneHindi(answerJson(msg), names);
  }

  /**
   * On for this farm (else 403), then the request is counted first (a row
   * with its estimated cost, so requests sent at once can't slip past),
   * then checked against: the overall Claude cap, this help's monthly
   * budget, this person's minute and day, and the farm's day (else 429,
   * and the row's cost goes to 0).
   */
  private async allowed(
    farm: FarmContext,
    cfg: AssistConfig | null,
    kind: string,
    estimate: (model: string) => number,
    now: number,
  ): Promise<{ cfg: AssistConfig; id: bigint }> {
    if (!cfg) throw coded(ForbiddenException, 'ASSIST_OFF', ASSIST_OFF_MESSAGE);
    // @MembersOnly() on the routes: always a member here.
    const userId = (farm.principal as { userId: string }).userId;
    const today = istDay(now);
    const dayStart = new Date(today.getTime() - IST_MS);
    const month = monthStartOf(today);
    const { id } = await this.repo.reserveCall({ farmId: farm.farmId, userId, kind, costUsd: estimate(cfg.model) });
    const [overallLeft, spent, minute, day, farmDay] = await Promise.all([
      this.ai.leftSince(month),
      this.repo.spentSince(month),
      this.repo.callsSince(userId, new Date(now - MINUTE)),
      this.repo.callsSince(userId, dayStart),
      this.repo.farmCallsSince(farm.farmId, dayStart),
    ]);
    // Counts and sums include this request's own row.
    const refusal =
      overallLeft <= 0 || spent > cfg.monthlyUsd
        ? ASSIST_BUDGET_MESSAGE
        : minute > cfg.perMinute
          ? ASSIST_MINUTE_MESSAGE
          : day > cfg.perDay
            ? ASSIST_DAILY_MESSAGE
            : farmDay > cfg.farmPerDay
              ? ASSIST_FARM_DAILY_MESSAGE
              : null;
    if (refusal) {
      await this.repo.settleCall(id, 0);
      throw codedStatus(429, 'ASSIST_LIMIT', refusal);
    }
    return { cfg, id };
  }

  /** Calls Claude and keeps the real cost; a failed call costs 0 but still counts. */
  private async ask(call: { id: bigint }, req: Parameters<ClaudeClient['ask']>[0]) {
    let msg: Awaited<ReturnType<ClaudeClient['ask']>>;
    try {
      msg = await this.claude.ask(req);
    } catch (e) {
      await this.repo.settleCall(call.id, 0);
      throw e;
    }
    await this.repo.settleCall(call.id, costUsd(msg.model, msg.usage, false));
    return msg;
  }

  /** The settings when this farm has the help on, else null. */
  private async configFor(farm: FarmContext): Promise<AssistConfig | null> {
    const cfg = assistConfig();
    if (!cfg) return null;
    const row = await this.repo.farmSlug(farm.farmId);
    return row && cfg.farms.includes(row.slug.toLowerCase()) ? cfg : null;
  }
}
