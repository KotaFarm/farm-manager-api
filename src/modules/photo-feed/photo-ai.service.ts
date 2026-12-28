import { Injectable } from '@nestjs/common';
import { AiSpend } from '../../common/ai/ai-spend';
import { photoLinkConfig } from '../../common/http/photo-links';
import { reportError } from '../../common/monitoring/errors';
import { ClaudeClient } from '../farm-health/claude.client';
import { answerJson, costUsd, istDay, monthStartOf } from '../farm-health/farm-health.logic';
import { signedImageUrl } from '../farm-health/farm-health.service';
import { photoAiConfig, type PhotoAiConfig } from './photo-ai.config';
import { PHOTOS_PER_ASK, photoLabelEstimateUsd, photoLabelRequest, toPhotoCrops } from './photo-ai.logic';
import { PhotoLabelsRepository } from './photo-labels.repository';

/** Most photos looked at in one run (the first runs work through the old photos). */
export const PHOTOS_PER_RUN = 400;
/** Requests at once. */
const AT_ONCE = 4;
/** No new request after this, so the function ends well within its time. */
export const RUN_MS = 45_000;
/** The viewer's copy: already made for every photo, so this reads no originals. */
const COPY_WIDTH = '1280';

export interface LabelRun {
  enabled: boolean;
  looked: number;
  labelled: number;
  costUsd: number;
}

/**
 * Names the crop in work photos (harvests, plantings and tree checks already
 * say theirs), so "okra" finds them. Runs daily (Vercel cron). Each photo is
 * looked at once, and each request's answers are saved before the next, so
 * a run cut short loses nothing. A failed request is tried on a later run.
 */
@Injectable()
export class PhotoAiService {
  constructor(
    private readonly repo: PhotoLabelsRepository,
    private readonly claude: ClaudeClient,
    private readonly ai: AiSpend,
  ) {}

  async run(cfg: PhotoAiConfig | null = photoAiConfig(), clock: () => number = Date.now): Promise<LabelRun> {
    const links = photoLinkConfig();
    const out: LabelRun = { enabled: !!cfg && !!links, looked: 0, labelled: 0, costUsd: 0 };
    if (!cfg || !links) return out;
    const start = clock();
    const month = monthStartOf(istDay(start));
    const [farms, spent, overallLeft] = await Promise.all([this.repo.farmsBySlug(cfg.farms), this.repo.spentSince(month), this.ai.leftSince(month)]);
    let left = Math.min(cfg.monthlyUsd - spent, overallLeft);

    for (const farm of farms) {
      const [photos, [allCrops]] = await Promise.all([this.repo.unlooked(farm.id, PHOTOS_PER_RUN), this.repo.names(farm.id)]);
      const crops = allCrops.filter((c) => c.active).map((c) => ({ id: String(c.id), name: c.name, localName: c.localName }));
      const asks = photos.flatMap((p) => {
        const imageUrl = signedImageUrl(p.url, links, cfg.apiOrigin, start, COPY_WIDTH);
        return imageUrl ? [{ ...p, imageUrl }] : [];
      });
      if (!crops.length) continue;
      const groups = Array.from({ length: Math.ceil(asks.length / PHOTOS_PER_ASK) }, (_, i) => asks.slice(i * PHOTOS_PER_ASK, (i + 1) * PHOTOS_PER_ASK));

      const look = async () => {
        for (let group = groups.shift(); group; group = groups.shift()) {
          const estimate = photoLabelEstimateUsd(cfg.model, group.length, crops.length);
          if (left < estimate || clock() - start > RUN_MS) return;
          left -= estimate;
          try {
            const msg = await this.claude.ask(photoLabelRequest(cfg.model, group, crops));
            const cost = costUsd(msg.model, msg.usage, false);
            left += estimate - cost;
            out.costUsd += cost;
            const seen = toPhotoCrops(answerJson(msg), group.length, crops);
            await this.repo.saveLooks(
              farm.id,
              group.map((p, i) => ({ photoId: p.photoId, cropId: seen[i] === null ? null : BigInt(seen[i]), costUsd: cost / group.length })),
              new Date(clock()),
            );
            out.looked += group.length;
            out.labelled += seen.filter((c) => c !== null).length;
          } catch (e) {
            await reportError(e);
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, look));
    }
    out.costUsd = Math.round(out.costUsd * 10_000) / 10_000;
    return out;
  }
}
