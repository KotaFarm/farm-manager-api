import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { FarmContext } from '../../common/auth/principal';
import type { PhotoLabelDto, PhotoSearchDto } from './dto/photo-feed.dto';
import { PhotoLabelsRepository, type AlbumRow, type LabelRow, type PhotoKey, type SearchFilter } from './photo-labels.repository';
import { decodePhotoCursor, encodePhotoCursor, toTerms, type NamedLabel } from './photo-search.logic';

/** Photos in one page of search results. */
export const SEARCH_PAGE = 60;
/** Starred photos drawn on the "To show" row. */
export const STAR_COVERS = 3;

/** What a photo shows, as labels. Most come from its entry, nobody typed them. */
export interface PhotoLabels {
  crop: NamedLabel | null;
  /** Where the crop label is from: the entry, Claude ("ai") or a person. */
  cropBy: LabelRow['cropBy'];
  places: NamedLabel[];
  starred: boolean;
}

/** "planting:12" → the row it names: plantings and tree checks share one photo table. */
export function keyOf(id: string): PhotoKey {
  const m = /^(work|harvest|planting|tree):(\d{1,18})$/.exec(id);
  if (!m) throw new BadRequestException('That is not a photo id');
  return { kind: m[1] === 'work' || m[1] === 'harvest' ? m[1] : 'record', photoId: BigInt(m[2]) };
}

export const keyName = (k: PhotoKey) => `${k.kind}:${k.photoId}`;

type Names = Awaited<ReturnType<PhotoLabelsRepository['names']>>;

function labeller([crops, zones]: Names) {
  const plain = (x: { id: bigint; name: string; localName: string | null }): NamedLabel => ({ id: String(x.id), name: x.name, localName: x.localName });
  const crop = new Map(crops.map((c) => [String(c.id), plain(c)]));
  const zone = new Map(zones.map((z) => [String(z.id), plain(z)]));
  const places = (ids: string[]) => ids.flatMap((id) => zone.get(id) ?? []);
  return {
    crop,
    zone,
    of: (r: LabelRow | undefined): PhotoLabels => ({
      crop: crop.get(r?.cropId ?? '') ?? null,
      cropBy: r?.cropBy ?? null,
      places: places(r?.zoneIds ?? []),
      starred: r?.starred ?? false,
    }),
  };
}

/** Labels on photos: reading, searching and fixing them. The rules for which label counts are in `labelled` (repository). */
@Injectable()
export class PhotoLabelsService {
  constructor(private readonly repo: PhotoLabelsRepository) {}

  /** Adds each photo's labels to it. */
  async decorate<T extends { id: string }>(farmId: string, items: T[]): Promise<(T & PhotoLabels)[]> {
    if (!items.length) return [];
    const [rows, names] = await Promise.all([this.repo.labelsOf(farmId, items.map((i) => keyOf(i.id))), this.repo.names(farmId)]);
    const label = labeller(names);
    const byKey = new Map(rows.map((r) => [keyName(r), r]));
    return items.map((i) => ({ ...i, ...label.of(byKey.get(keyName(keyOf(i.id)))) }));
  }

  /** One page of photos that match, as keys; `labels` gives each one's labels. */
  async find(farmId: string, q: PhotoSearchDto) {
    const after = q.cursor ? decodePhotoCursor(q.cursor) : null;
    if (q.cursor && !after) throw new BadRequestException('cursor is not valid');
    const names = await this.repo.names(farmId);
    const label = labeller(names);
    const filter: SearchFilter = {
      terms: toTerms(
        q.q ?? '',
        names[0].map((c) => ({ id: String(c.id), name: c.name, localName: c.localName, aliases: c.aliases.map((a) => a.alias) })),
        [...label.zone.values()],
      ),
      cropId: q.cropId,
      zoneId: q.zoneId,
      month: q.month,
      starred: q.starred,
    };
    const [rows, total] = await Promise.all([
      this.repo.search(farmId, filter, after, SEARCH_PAGE + 1),
      after ? Promise.resolve(null) : this.repo.count(farmId, filter),
    ]);
    const page = rows.slice(0, SEARCH_PAGE);
    return { rows: page, total, nextCursor: rows.length > SEARCH_PAGE ? encodePhotoCursor(page[SEARCH_PAGE - 1]) : null, labels: label.of };
  }

  /** What there is to browse: crops and places with photos (most first), months, and "To show". */
  async albums(ctx: FarmContext) {
    const [names, [crops, places, months, starred]] = await Promise.all([this.repo.names(ctx.farmId), this.repo.albums(ctx.farmId, STAR_COVERS)]);
    const label = labeller(names);
    const named = (rows: AlbumRow[], list: Map<string, NamedLabel>) =>
      rows.flatMap((r) => {
        const x = list.get(r.id);
        return x ? [{ ...x, count: r.count, cover: r.cover }] : [];
      });
    return {
      crops: named(crops, label.crop),
      places: named(places, label.zone),
      months,
      starred: { count: starred[0]?.total ?? 0, covers: starred.map((s) => s.url) },
    };
  }

  /** Fix a photo's crop or place, or star it. Answers its labels as they are now. */
  async update(ctx: FarmContext, id: string, dto: PhotoLabelDto): Promise<PhotoLabels & { id: string }> {
    const key = keyOf(id);
    const [mine, names] = await Promise.all([this.repo.labelsOf(ctx.farmId, [key]), this.repo.names(ctx.farmId)]);
    if (!mine.length) throw new NotFoundException('Photo not found');
    const label = labeller(names);
    if (dto.cropId && !label.crop.has(dto.cropId)) throw new BadRequestException('That crop is not on this farm');
    if (dto.zoneId && !label.zone.has(dto.zoneId)) throw new BadRequestException('That place is not on this farm');
    await this.repo.save(ctx.farmId, key, {
      ...(dto.cropId !== undefined ? { cropId: dto.cropId === null ? null : BigInt(dto.cropId), cropBy: 'person' as const } : {}),
      ...(dto.zoneId !== undefined ? { zoneId: dto.zoneId === null ? null : BigInt(dto.zoneId) } : {}),
      ...(dto.starred !== undefined ? { starred: dto.starred } : {}),
      // @MembersOnly() on the route: always a member here.
      updatedBy: (ctx.principal as { userId: string }).userId,
    });
    const [now] = await this.repo.labelsOf(ctx.farmId, [key]);
    return { id, ...label.of(now) };
  }
}
