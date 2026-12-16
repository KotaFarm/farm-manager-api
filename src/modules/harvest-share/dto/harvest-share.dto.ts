import { Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class HarvestShareDto {
  /** First day of the report, the farm's day (`YYYY-MM-DD`). */
  @Matches(DAY, { message: 'from must be a day like 2026-12-01' })
  from!: string;

  /** Last day of the report (`YYYY-MM-DD`), not after today; at most 366 days after `from`. */
  @Matches(DAY, { message: 'to must be a day like 2026-12-15' })
  to!: string;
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
  /** Reports left this week after this one. */
  left!: number;
  perWeek!: number;
}
