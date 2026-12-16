import { IsBoolean, IsOptional, Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class HarvestShareDto {
  /** First day of the report, the farm's day (`YYYY-MM-DD`). */
  @Matches(DAY, { message: 'from must be a day like 2026-12-01' })
  from!: string;

  /** Last day of the report (`YYYY-MM-DD`), not after today; at most 366 days after `from`. */
  @Matches(DAY, { message: 'to must be a day like 2026-12-15' })
  to!: string;

  /**
   * Add up to 3 of the range's best harvest photos (Claude picks them and
   * leaves out poor ones; none when none is good enough or AI is off).
   */
  @IsOptional()
  @IsBoolean()
  photos?: boolean;
}

export class HarvestShareStatusDto {
  /** Reports a farm may make each week (Monday to Sunday, India time). */
  perWeek!: number;
  /** Reports made this week. */
  used!: number;
  /** Reports left this week. */
  left!: number;
  /** When the count starts again (Monday 00:00 India time, ISO 8601). */
  resetsAt!: string;
  /** Whether Claude writes the words (else plain words from the numbers). */
  ai!: boolean;
}

export class HarvestShareAnswerDto {
  /** The card (PNG), a signed link that works for about a week. */
  url!: string;
  from!: string;
  to!: string;
  title!: string;
  headline!: string;
  highlights!: string[];
  /** Kilograms in the range. */
  weightKg!: number;
  /** Claude wrote the words. */
  ai!: boolean;
  /** Photos drawn on the card (0 when none was asked for or none was good enough). */
  photos!: number;
  /** The same days, records and choices as a saved report: that one, not made again and not counted. */
  cached!: boolean;
  /** Reports left this week after this one. */
  left!: number;
  perWeek!: number;
}

export class HarvestShareSavedDto {
  id!: string;
  from!: string;
  to!: string;
  title!: string;
  headline!: string;
  weightKg!: number;
  /** Harvest photos on the card. */
  photos!: number;
  ai!: boolean;
  /** The card (PNG), a signed link made fresh with each list. */
  url!: string;
  /** The farm day it was made (`YYYY-MM-DD`). */
  madeOn!: string;
}
