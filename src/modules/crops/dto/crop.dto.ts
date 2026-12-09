import { ShowHiddenDto } from '../../../common/utils/show-hidden.dto';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { CropCategory, StockOverride } from '@prisma/client';

export class CreateCropDto {
  /** English name shown everywhere, e.g. "Okra". */
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  /** Hindi name for the app, e.g. "भिंडी". Left out: filled in automatically from the English name. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  @IsOptional()
  @IsEnum(CropCategory)
  category?: CropCategory;

  /** The owner's own remarks, e.g. variety or where the seed came from. Never shown publicly or to workers. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** One line for the public website, e.g. "Glossy purple, picked young". Shown publicly (unlike notes). */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  /** The description in Hindi for the app. Left out: filled in automatically from `description`. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  localDescription?: string;

  /** Days a picking stays sellable (1–365): how far back the public availability counts harvests. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  shelfLifeDays?: number;
}

export class UpdateCropDto {
  /** New English name. Every harvest, sale, planting and tree shows it at once (they link by id); the old name is kept as an alias. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  /**
   * Hindi name (the owner's own). Left out or unchanged while `name`
   * changes, or empty: filled in again from the English name.
   */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  @IsOptional()
  @IsEnum(CropCategory)
  category?: CropCategory;

  /** The owner's own remarks; an empty string removes them. Never shown publicly or to workers. */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** One public line for the website; an empty string removes it. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  /**
   * The description in Hindi (the owner's own). Left out or unchanged
   * while `description` changes, or empty: filled in again from it.
   */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  localDescription?: string;

  /** Days a picking stays sellable (1–365); null removes it (the default window is used). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  shelfLifeDays?: number | null;

  /** Stock shown on the public website: AVAILABLE or OUT_OF_STOCK whatever the harvests say; null goes back to automatic. */
  @IsOptional()
  @IsEnum(StockOverride)
  stockOverride?: StockOverride | null;

  /** false hides the crop from pickers (its records stay); true shows it again. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** `all=true`: hidden crops too, with how many records use each (the Crops screen). */
export class CropQueryDto extends ShowHiddenDto {}
