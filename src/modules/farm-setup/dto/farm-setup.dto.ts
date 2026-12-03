import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Units a farm's area (and its fields' areas) can be given in. */
export const AREA_UNITS = ['acre', 'hectare'] as const;
export type AreaUnit = (typeof AREA_UNITS)[number];

/** Largest area accepted, in either unit: a typo guard, not a business rule. */
export const MAX_AREA = 1_000_000;

/** Profile fields shared by "set up a farm" and "edit farm profile". null clears one. */
export class FarmProfileDto {
  /** Total farm area, in `areaUnit`. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_AREA)
  area?: number | null;

  /** 'acre' or 'hectare'. Fields' areas use the same unit. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsIn(AREA_UNITS)
  areaUnit?: AreaUnit | null;

  /** Village or town and district, e.g. "Kota, Rajasthan". */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(120)
  place?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(60)
  state?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(60)
  country?: string | null;

  /** Map pin. Send both or neither. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsLatitude()
  latitude?: number | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsLongitude()
  longitude?: number | null;

  /** IANA time zone, e.g. "Asia/Kolkata". Days are counted in it. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  timezone?: string;
}

/** POST /v1/farms: set up a new farm. The caller becomes its Owner. */
export class CreateFarmDto extends FarmProfileDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  /** Field (zone) names to start with, e.g. ["Okra Field", "Orchard"]. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  fields?: string[];

  /** Crop names to start with, e.g. ["Okra", "Tomato"]. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  crops?: string[];
}

/** PATCH /v1/farms/profile (Owners). Only sent fields change. */
export class UpdateFarmProfileDto extends FarmProfileDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;
}

