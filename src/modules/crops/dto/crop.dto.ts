import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { CropCategory } from '@prisma/client';

export class CreateCropDto {
  /** English name shown everywhere, e.g. "Okra". */
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  /** Hindi name for the workers' screens, e.g. "भिंडी". */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  @IsOptional()
  @IsEnum(CropCategory)
  category?: CropCategory;
}

export class UpdateCropDto {
  /** New English name. Every harvest, sale, planting and tree shows it at once (they link by id); the old name is kept as an alias. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  /** Hindi name; an empty string removes it. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  @IsOptional()
  @IsEnum(CropCategory)
  category?: CropCategory;

  /** false hides the crop from pickers (its records stay); true shows it again. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class CropQueryDto {
  /** ?all=true: hidden crops too, with how many records use each (the Crops screen). */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  all?: boolean;
}
