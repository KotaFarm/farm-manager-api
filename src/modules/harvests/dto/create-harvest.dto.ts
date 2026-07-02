import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { HarvestQuality, PhotoSource } from '@prisma/client';

export class HarvestPhotoInput {
  @IsUrl()
  url!: string;

  @IsOptional()
  @IsEnum(PhotoSource)
  source?: PhotoSource;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  caption?: string;
}

export class CreateHarvestDto {
  /** ISO date, e.g. "2026-04-24" */
  @IsDateString()
  harvestDate!: string;

  /** Crop name — canonical or vernacular (resolved via aliases). */
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  crop!: string;

  @IsNumber()
  @Min(0)
  weightKg!: number;

  @IsOptional()
  @IsEnum(HarvestQuality)
  quality?: HarvestQuality;

  @IsOptional()
  @IsInt()
  @Min(0)
  unitCount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  unitLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HarvestPhotoInput)
  photos?: HarvestPhotoInput[];
}
