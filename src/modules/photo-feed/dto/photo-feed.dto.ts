import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';

export const FEED_KINDS = ['work', 'harvest', 'planting', 'tree'] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

export class PhotoFeedQueryDto {
  /** First day (ISO date, inclusive). Default: 30 days before `to`. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Last day (ISO date, inclusive). Default: today. */
  @IsOptional()
  @IsDateString()
  to?: string;

  /** Only photos of this kind of entry. */
  @IsOptional()
  @IsIn(FEED_KINDS)
  kind?: FeedKind;

  /** Only photos from this field (work, plantings and trees there; harvests have no field). */
  @IsOptional()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;
}

/** Finding photos by their labels, of any age. Every filter given must match. */
export class PhotoSearchDto {
  /** Words: crop or place (English or Hindi, the start is enough), month, year, work type, person, note. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  /** Only photos labelled with this crop. */
  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  /** Only photos labelled with this place (zone). */
  @IsOptional()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  /** Only this month, "2026-10". */
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must look like 2026-10' })
  month?: string;

  /** Only starred photos ("To show"). */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  starred?: boolean;

  /** `nextCursor` of the page before. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,80}$/, { message: 'cursor is not valid' })
  cursor?: string;
}

/** Fixing a photo's labels: send only what changes. */
export class PhotoLabelDto {
  /** The crop in the photo; null = no crop in it. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string | null;

  /** The place (zone); null = back to the entry's own. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string | null;

  /** In "To show" or not. */
  @IsOptional()
  @IsBoolean()
  starred?: boolean;
}
