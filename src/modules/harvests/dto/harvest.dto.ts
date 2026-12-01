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

export class HarvestPhotoInput {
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
}

class DateRangeDto {
  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class HarvestQueryDto extends DateRangeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;
}

/** Public feed: just how many. */
export class PublicHarvestQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export const HARVEST_GROUPS = ['crop', 'month', 'grade', 'worker'] as const;
export type HarvestGroup = (typeof HARVEST_GROUPS)[number];

export class HarvestReportQueryDto extends DateRangeDto {
  @IsIn(HARVEST_GROUPS)
  groupBy!: HarvestGroup;
}

export class HarvestExportQueryDto extends DateRangeDto {}
