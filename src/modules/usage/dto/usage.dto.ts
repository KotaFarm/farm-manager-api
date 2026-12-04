import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/**
 * Names the app uses for screens and actions: lower case route or action
 * names such as `owner-add-work`, `tree/[id]`, `save:work`. Never typed text.
 */
export const USAGE_NAME = /^[a-z0-9][a-z0-9/_:.\-[\]]{0,59}$/;

/** Most events in one batch. */
export const USAGE_BATCH = 200;

/** Longest time on one screen that is believed (6 hours). */
export const USAGE_MAX_MS = 6 * 60 * 60 * 1000;

export const USAGE_KINDS = ['screen', 'action'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export class UsageEventDto {
  /** The phone's id for this event (resending a batch adds nothing twice). */
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  id!: string;

  /** `screen`: a visit to a screen. `action`: something done (save, edit, delete…). */
  @IsIn(USAGE_KINDS)
  kind!: UsageKind;

  /** The screen's route (`owner-add-work`) or the action (`save:work`). */
  @IsString()
  @Matches(USAGE_NAME)
  name!: string;

  /** For an action: the screen it happened on. */
  @IsOptional()
  @IsString()
  @Matches(USAGE_NAME)
  screen?: string;

  /** For a screen visit: how long it stayed open, in milliseconds. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(USAGE_MAX_MS)
  ms?: number;

  /** When it happened (a screen visit: when it opened), ISO 8601 with zone. */
  @IsISO8601({ strict: true })
  at!: string;
}

export class UsageBatchDto {
  @IsArray()
  @ArrayMaxSize(USAGE_BATCH)
  @ValidateNested({ each: true })
  @Type(() => UsageEventDto)
  events!: UsageEventDto[];

  /** `ios`, `android` or `web`. */
  @IsOptional()
  @IsIn(['ios', 'android', 'web'])
  platform?: string;

  /** The app's version (app.json). */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  appVersion?: string;
}

export class UsageQueryDto {
  /** How many days back to look (default 30, at most 365). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  days?: number;
}

/** One person's use of the app in the period. */
export class UsagePersonDto {
  /** `member:<profile id>` or `worker:<worker id>`. */
  key!: string;
  label!: string;
  kind!: 'member' | 'worker';
  /** Their latest event. */
  lastAt!: Date;
  /** Days (India time) they used the app. */
  activeDays!: number;
  screens!: number;
  actions!: number;
  /** Time on screens, in minutes. */
  minutes!: number;
}

/** How often one screen was opened or one action done. */
export class UsageCountDto {
  kind!: string;
  name!: string;
  /** For actions: the screen they were done on (null for screen visits, or an action off any screen). */
  screen!: string | null;
  count!: number;
  /** How many different people. */
  people!: number;
  /** Time on this screen, in minutes (0 for actions). */
  minutes!: number;
}

export class UsageSummaryDto {
  days!: number;
  since!: Date;
  people!: UsagePersonDto[];
  events!: UsageCountDto[];
}
