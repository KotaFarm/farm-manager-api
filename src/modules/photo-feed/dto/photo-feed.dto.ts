import { IsDateString, IsIn, IsOptional, Matches } from 'class-validator';
import { ID_MESSAGE, ID_PATTERN } from '../../../common/utils/id.dto';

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
