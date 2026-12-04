import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

class PublicDateRangeDto {
  /** First day to include (YYYY-MM-DD). */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Last day to include (YYYY-MM-DD). */
  @IsOptional()
  @IsDateString()
  to?: string;
}

/** One page of the public harvest list, newest first. */
export class PublicHarvestListQueryDto extends PublicDateRangeDto {
  /** Harvests per page (default 50, at most 200). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  /** `nextCursor` from the previous page (opaque; an old bare harvest id still works). */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'cursor must be the nextCursor of a previous page' })
  cursor?: string;
}

export const PUBLIC_SUMMARY_GROUPS = ['crop', 'month'] as const;
export type PublicSummaryGroup = (typeof PUBLIC_SUMMARY_GROUPS)[number];

/** Harvest totals. All-time (no `from`) totals include the pre-tracking baseline. */
export class PublicHarvestSummaryQueryDto extends PublicDateRangeDto {
  /** Group by crop (default) or by month (YYYY-MM). */
  @IsOptional()
  @IsIn(PUBLIC_SUMMARY_GROUPS)
  groupBy?: PublicSummaryGroup;
}
