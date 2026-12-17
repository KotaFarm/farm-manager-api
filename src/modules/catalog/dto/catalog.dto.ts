import { ShowHiddenDto } from '../../../common/utils/show-hidden.dto';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  Max,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';

export class CreateZoneDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  /** Hindi name workers see, e.g. "भिंडी खेत". Left out (or empty): Claude writes one when the form help is on. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  /** The main crop grown in this zone (optional). */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string;

  /** Size of the field, in the farm's area unit (see GET /v1/farms/profile). null clears it. */
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  area?: number | null;

  /** What this zone is, e.g. "Native trees left to grow wild". Empty clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateZoneDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  /** Hindi name workers see, e.g. "भिंडी खेत". Left out (or empty): Claude writes one when the form help is on. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localName?: string;

  /** null removes the crop link. */
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IdString()
  @Matches(ID_PATTERN, { message: `cropId ${ID_MESSAGE}` })
  cropId?: string | null;

  /** Size of the field, in the farm's area unit (see GET /v1/farms/profile). null clears it. */
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  area?: number | null;

  /** What this zone is, e.g. "Native trees left to grow wild". Empty clears it. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class CreateActivityTypeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  /** Label in the workers' language, e.g. "निराई". */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  localName?: string;

  /** Icon key the app understands, e.g. "weeding". */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  icon?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateActivityTypeDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  localName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  icon?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/** `all=true` (or the older `includeInactive=true`) also returns hidden entries. */
export class CatalogQueryDto extends ShowHiddenDto {}
