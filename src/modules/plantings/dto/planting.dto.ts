import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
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
import { PhotoSource, PlantingMethod, PlantingStatus, TreeHealth } from '@prisma/client';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';
import { PhotoMetaInput } from '../../../common/utils/photo-meta.dto';

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const CLIENT_ID_MESSAGE = 'clientId must be 8–64 letters, digits, - or _';

export class PhotoInput extends PhotoMetaInput {
  @IsUrl({ require_tld: false })
  url!: string;

  @IsOptional()
  @IsEnum(PhotoSource)
  source?: PhotoSource;

  /** e.g. "Full", "Trunk", "Leaves". */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  caption?: string;
}

/** A sowing or transplanting. */
export class CreatePlantingDto {
  /** ISO date, e.g. "2026-09-22". */
  @IsDateString()
  sowDate!: string;

  /** Crop from GET /crops. */
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId!: string;

  /** Zone from GET /zones. */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @IsEnum(PlantingMethod)
  method?: PlantingMethod;

  /** Seed used, in kilograms (0.02 = 20 g). */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(100000)
  seedKg?: number;

  /** Number of plants or saplings put in. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000000)
  saplings?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos?: PhotoInput[];
}

/** Fix a mistake or mark it finished. null clears an optional field. */
export class UpdatePlantingDto {
  @IsOptional()
  @IsDateString()
  sowDate?: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(PlantingMethod)
  method?: PlantingMethod | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(PlantingStatus)
  status?: PlantingStatus | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(100000)
  seedKg?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(1000000)
  saplings?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  /**
   * true: someone checked it is still growing (Today's "Still growing?"
   * check). Today stops asking about it for a while. Sent alone, it is not
   * an edit: the AppSheet sync keeps updating the planting.
   */
  @IsOptional()
  @IsBoolean()
  stillGrowing?: boolean;

  /**
   * Photos taken with this change (e.g. the bed when it is marked finished
   * or still growing). Added to the planting's photos; old ones stay.
   * Without a caption they are labelled by the change: "Finished", "Still
   * growing", else "Update".
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos?: PhotoInput[];
}

export class PlantingQueryDto {
  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Inclusive, ISO date. */
  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @IsEnum(PlantingStatus)
  status?: PlantingStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

/** A tagged tree. */
export class CreateTreeDto {
  /** The label on the tree, e.g. "S-001". Unique on the farm. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  tag!: string;

  /** Species, from GET /crops. */
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId!: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @IsDateString()
  taggedDate?: string;

  @IsOptional()
  @IsEnum(TreeHealth)
  health?: TreeHealth;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;
}

/** Send only what changes; null clears an optional field. */
export class UpdateTreeDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  tag?: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  taggedDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsEnum(TreeHealth)
  health?: TreeHealth | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class TreeQueryDto {
  @IsOptional()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  @IsOptional()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;
}

/** One look at a tree, with photos. */
export class CreateTreeCheckDto {
  /** ISO date, e.g. "2026-09-06". */
  @IsDateString()
  checkDate!: string;

  /** Also updates the tree's health. */
  @IsOptional()
  @IsEnum(TreeHealth)
  health?: TreeHealth;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Made by the phone when first saved; a retried send is kept only once. */
  @IsOptional()
  @Matches(CLIENT_ID, { message: CLIENT_ID_MESSAGE })
  clientId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PhotoInput)
  photos?: PhotoInput[];
}
