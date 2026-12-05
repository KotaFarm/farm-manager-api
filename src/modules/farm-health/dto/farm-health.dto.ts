import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class FarmHealthQueryDto {
  /** Monday the report's week starts on (ISO date). Leave out for the latest. */
  @IsOptional()
  @IsDateString()
  week?: string;
}

/** What a farm review run started by hand may change (the daily cron sends none). */
export class FarmReviewRunDto {
  /** This run's spending limit in US dollars (at most 40), in place of what's left of the monthly cap. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(40)
  maxUsd?: number;

  /** Photos looked at per entry (1–10). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  perEntry?: number;

  /** "1": write a review even if this month has one. */
  @IsOptional()
  @IsIn(['0', '1'])
  force?: string;
}
