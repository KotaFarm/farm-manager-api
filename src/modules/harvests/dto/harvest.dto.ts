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
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { HarvestQuality, PhotoSource } from '@prisma/client';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';
import { PhotoMetaInput } from '../../../common/utils/photo-meta.dto';
import { DateRangeDto, PagedListDto } from '../../../common/utils/query.dto';

export class HarvestPhotoInput extends PhotoMetaInput {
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

/** One harvest: one crop, one day, one weighing. */
export class CreateHarvestDto {
  /** ISO date, e.g. "2026-12-01". */
  @IsDateString()
  harvestDate!: string;

  /** Crop from the farm's crop list (GET /crops). Use this or `crop`. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  /**
   * Members only: a crop name, canonical or local ("Dhaniya"). Matched by
   * name or alias; a new crop is created if none matches.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  crop?: string;

  /** Kilograms, up to 2 decimals. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  weightKg!: number;

  /** Grade. Leave out if not graded. */
  @IsOptional()
  @IsEnum(HarvestQuality)
  quality?: HarvestQuality;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /**
   * Made by the phone when the harvest is first saved. If the same harvest
   * is sent twice (offline retry), the API keeps just one.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/, { message: 'clientId must be 8–64 letters, digits, - or _' })
  clientId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => HarvestPhotoInput)
  photos?: HarvestPhotoInput[];
}

/** Fix a mistake. Send only what changes; null clears grade or notes. */
export class UpdateHarvestDto {
  @IsOptional()
  @IsDateString()
  harvestDate?: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100000)
  weightKg?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(HarvestQuality)
  quality?: HarvestQuality | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  /**
   * Photos to add (uploaded with `POST /uploads/photo`). They go after the
   * harvest's own photos, which stay; a photo the harvest already has is
   * skipped, so a resent fix adds nothing twice.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => HarvestPhotoInput)
  photos?: HarvestPhotoInput[];
}


export class HarvestQueryDto extends PagedListDto {
  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;
}

/** Longest look back for the farm's harvests (`GET /harvests/farm`). */
export const FARM_HARVEST_MAX_DAYS = 7;

export class FarmHarvestsQueryDto {
  /** Farm days to show, today included (default 2: today and yesterday; at most 7). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(FARM_HARVEST_MAX_DAYS)
  days?: number;
}

export const HARVEST_GROUPS = ['crop', 'month', 'grade', 'worker'] as const;
export type HarvestGroup = (typeof HARVEST_GROUPS)[number];

export class HarvestReportQueryDto extends DateRangeDto {
  @IsIn(HARVEST_GROUPS)
  groupBy!: HarvestGroup;
}

export class HarvestExportQueryDto extends DateRangeDto {}
