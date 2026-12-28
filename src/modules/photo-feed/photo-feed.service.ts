import { BadRequestException, Injectable } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import { personLabel, type Person } from '../../common/utils/audit';
import type { FeedKind, PhotoFeedQueryDto, PhotoSearchDto } from './dto/photo-feed.dto';
import { PhotoFeedRepository, type FeedFilter } from './photo-feed.repository';
import type { PhotoTable } from './photo-labels.repository';
import { PhotoLabelsService, keyName, keyOf, type PhotoLabels } from './photo-labels.service';

/** Most photos in one answer; `more` says there are older ones in the range. */
export const FEED_LIMIT = 200;
/** Days shown when no range is given. */
export const FEED_DAYS = 30;

const day = (d: Date) => d.toISOString().slice(0, 10);
/** India is UTC+05:30. */
const IST_MS = 330 * 60_000;
const who = (r: { worker: { name: string } | null; enteredBy: Person }) => r.worker?.name ?? personLabel(r.enteredBy) ?? 'Unknown';
/** When and where a photo was taken, and when it was saved. */
const shot = (p: { takenAt: Date | null; createdAt: Date; latitude: unknown; longitude: unknown }) => ({
  takenAt: p.takenAt,
  savedAt: p.createdAt,
  latitude: p.latitude == null ? null : Number(p.latitude),
  longitude: p.longitude == null ? null : Number(p.longitude),
});
const unique = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

/** A photo without its labels. */
export interface BareFeedItem {
  /** `<kind>:<photo id>`, unique in the feed. */
  id: string;
  kind: FeedKind;
  url: string;
  caption: string | null;
  /** The entry's day (ISO date). */
  date: string;
  /** When the photo was taken (its own date), or null when unknown. */
  takenAt: Date | null;
  /** When it reached the server. */
  savedAt: Date;
  /** Where it was taken, when known. */
  latitude: number | null;
  longitude: number | null;
  /** Who added it. */
  by: string;
  /** e.g. "Weeding", "Okra · 2.5 kg", "Tree S-001 · Guava". */
  title: string;
  /** Field, when known. */
  where: string | null;
  note: string | null;
  /** The entry's id (activity, harvest, planting or tree check). */
  entryId: string;
}

/** A photo in the feed or a search, with its labels. */
export type FeedItem = BareFeedItem & PhotoLabels;

type Rows = Awaited<ReturnType<PhotoFeedRepository['byIds']>>;

/** Photo rows → what the app shows (labels are added by PhotoLabelsService). */
export function toFeedItems(work: Rows[0], harvests: Rows[1], records: Rows[2]): BareFeedItem[] {
  return [
    ...work.map((p) => {
      const a = p.activity;
      const types = unique(a.lines.map((l) => l.activityType.name));
      return {
        id: `work:${p.id}`, kind: 'work' as const, url: p.url, caption: p.caption, date: day(a.activityDate), ...shot(p),
        by: who(a), title: types.length ? types.join(', ') : 'Photo update',
        where: p.caption ?? (unique(a.lines.map((l) => l.zone?.name)).join(', ') || null),
        note: a.description, entryId: String(a.id),
      };
    }),
    ...harvests.map((p) => {
      const h = p.harvest;
      return {
        id: `harvest:${p.id}`, kind: 'harvest' as const, url: p.url, caption: p.caption, date: day(h.harvestDate), ...shot(p),
        by: who(h), title: `${h.crop.name} · ${Number(h.weightKg)} kg`, where: null, note: h.notes, entryId: String(h.id),
      };
    }),
    ...records.flatMap((p): BareFeedItem[] => {
      if (p.planting) {
        const pl = p.planting;
        return [{
          id: `planting:${p.id}`, kind: 'planting', url: p.url, caption: p.caption, date: day(pl.sowDate), ...shot(p),
          by: who(pl), title: `${pl.crop.name} planting`, where: pl.zone?.name ?? null, note: pl.notes, entryId: String(pl.id),
        }];
      }
      if (p.treeCheck) {
        const c = p.treeCheck;
        return [{
          id: `tree:${p.id}`, kind: 'tree', url: p.url, caption: p.caption, date: day(c.checkDate), ...shot(p),
          by: who(c), title: `Tree ${c.tree.tag} · ${c.tree.crop.name}`, where: null, note: c.notes, entryId: String(c.id),
        }];
      }
      return [];
    }),
  ];
}

/**
 * The owner's "Latest photos": every photo from work entries, harvests,
 * plantings and tree checks, newest day first. Workers see only their own.
 */
@Injectable()
export class PhotoFeedService {
  constructor(
    private readonly repo: PhotoFeedRepository,
    private readonly labels: PhotoLabelsService,
  ) {}

  /** `limit`: most photos in the answer (Today asks for a few). */
  async feed(ctx: FarmContext, q: PhotoFeedQueryDto, limit = FEED_LIMIT) {
    // Default: up to today on the farm (India time), or entries saved after
    // midnight there were missing until 05:30.
    const to = q.to ? new Date(q.to) : new Date(`${day(new Date(Date.now() + IST_MS))}T00:00:00Z`);
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - (FEED_DAYS - 1) * 86_400_000);
    if (from > to) throw new BadRequestException('from must be on or before to');
    const f: FeedFilter = {
      farmId: ctx.farmId,
      from,
      to,
      zoneId: q.zoneId ? BigInt(q.zoneId) : undefined,
      workerId: ctx.principal.kind === 'worker' ? ctx.principal.workerId : undefined,
    };
    const wants = (k: FeedKind) => !q.kind || q.kind === k;
    const take = limit + 1;
    const [work, harvests, records] = await Promise.all([
      wants('work') ? this.repo.workPhotos(f, take) : [],
      // Harvests aren't tied to a field.
      wants('harvest') && !f.zoneId ? this.repo.harvestPhotos(f, take) : [],
      wants('planting') || wants('tree') ? this.repo.recordPhotos(f, take, { planting: wants('planting'), tree: wants('tree') }) : [],
    ]);

    const items = toFeedItems(work, harvests, records);

    const order = (i: BareFeedItem) => (i.takenAt ?? i.savedAt).getTime();
    items.sort((a, b) => b.date.localeCompare(a.date) || order(b) - order(a));
    return { from: day(from), to: day(to), items: await this.labels.decorate(ctx.farmId, items.slice(0, limit)), more: items.length > limit };
  }

  /**
   * Photos of any age by their labels: words ("okra oct", "भिंडी"), a crop,
   * a place, a month, starred. Newest day first, `SEARCH_PAGE` at a time;
   * `total` comes with the first page only.
   */
  async search(ctx: FarmContext, q: PhotoSearchDto) {
    const found = await this.labels.find(ctx.farmId, q);
    const ids = (kind: PhotoTable) => found.rows.filter((r) => r.kind === kind).map((r) => r.photoId);
    const rows = await this.repo.byIds(ctx.farmId, { work: ids('work'), harvest: ids('harvest'), record: ids('record') });
    const byKey = new Map(toFeedItems(...rows).map((i) => [keyName(keyOf(i.id)), i]));
    // A photo deleted between the two reads is simply left out.
    const items = found.rows.flatMap((r) => {
      const item = byKey.get(keyName(r));
      return item ? [{ ...item, ...found.labels(r) }] : [];
    });
    return { items, total: found.total, nextCursor: found.nextCursor };
  }
}
