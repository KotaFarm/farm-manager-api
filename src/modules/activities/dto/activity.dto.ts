import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PhotoSource } from '@prisma/client';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';
import { PhotoMetaInput } from '../../../common/utils/photo-meta.dto';
import { DateRangeDto, PagedListDto } from '../../../common/utils/query.dto';

/** One line: what was done, where, by how many people, how many hours each. */
export class ActivityLineInput {
  @IdString()
  @Matches(ID_PATTERN, { message: `activityTypeId ${ID_MESSAGE}` })
  activityTypeId!: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  workerCount?: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.25)
  @Max(24)
  hoursEach!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ActivityPhotoInput extends PhotoMetaInput {
  @IsUrl({ require_tld: false })
  url!: string;

  @IsOptional()
  @IsEnum(PhotoSource)
  source?: PhotoSource;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  caption?: string;
}

/**
 * A work-log entry. Either a free-text description (the existing web app)
 * or structured lines (the worker app) — or both.
 */
export class CreateActivityDto {
  /** ISO date, e.g. "2026-11-29". */
  @IsDateString()
  activityDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /**
   * Made by the phone when the entry is first saved. If the same entry is
   * sent twice (offline retry), the API keeps just one.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: 'clientId must be 8–64 letters, digits, - or _' })
  clientId?: string;

  /**
   * Members only: the worker who did this work (a worker on this farm).
   * Left out, the entry is the member's own. Ignored when a worker sends it.
   */
  @IsOptional()
  @IsUUID()
  workerId?: string;

  /**
   * Members only: work done by someone who isn't a registered worker (a
   * temporary hire), by the name typed, e.g. "Ramesh" or "Day labourers".
   * Not with `workerId`. Ignored when a worker sends it.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  otherWorker?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ActivityLineInput)
  lines?: ActivityLineInput[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ActivityPhotoInput)
  photos?: ActivityPhotoInput[];
}

/**
 * Fix a work entry. Send only what changes. `lines`, when sent, replace all
 * of the entry's lines (send the full list); an empty list removes them.
 * `description: null` clears it.
 */
export class UpdateActivityDto {
  /** ISO date, e.g. "2026-11-29". */
  @IsOptional()
  @IsDateString()
  activityDate?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ActivityLineInput)
  lines?: ActivityLineInput[];
}

export class ActivityQueryDto extends PagedListDto {
  @IsOptional()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `activityTypeId ${ID_MESSAGE}` })
  activityTypeId?: string;

  @IsOptional()
  @Matches(/^[0-9a-f-]{36}$/i, { message: 'workerId must be a worker id' })
  workerId?: string;
}

export const REPORT_GROUPS = ['zone', 'crop', 'activityType', 'worker', 'month'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export class LabourReportQueryDto extends DateRangeDto {
  @IsIn(REPORT_GROUPS)
  groupBy!: ReportGroup;
}

export class ExportQueryDto extends DateRangeDto {}
