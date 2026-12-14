import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ID_MESSAGE, ID_PATTERN, IdString } from '../../../common/utils/id.dto';
import { DOCUMENT_TYPES, type DocumentContentType } from '../../uploads/uploads.service';
import { ASSET_KINDS, DOCUMENT_KINDS, type AssetKind, type DocumentKind } from '../kinds';

const notNull = (_o: unknown, v: unknown) => v !== null;

/** A tubewell, tank, drip line, shade net… */
export class CreateAssetDto {
  /** One of the infrastructure kinds (GET /farm-assets/kinds). */
  @IsIn(Object.keys(ASSET_KINDS))
  kind!: AssetKind;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  /** The zone it is in (optional). */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  /** For an irrigation system: the water source that feeds it (another item). */
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `sourceId ${ID_MESSAGE}` })
  sourceId?: string;

  /** Depth, pump HP, size, make… */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;

  /** False when it is broken or not in use. */
  @IsOptional()
  @IsBoolean()
  working?: boolean;

  /** ISO date it was put in, e.g. "2024-03-01". */
  @IsOptional()
  @IsDateString()
  installedOn?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/** Only sent fields change; null clears zone, source, details or date. */
export class UpdateAssetDto {
  @IsOptional()
  @IsIn(Object.keys(ASSET_KINDS))
  kind?: AssetKind;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @ValidateIf(notNull)
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IdString()
  @Matches(ID_PATTERN, { message: `sourceId ${ID_MESSAGE}` })
  sourceId?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IsString()
  @MaxLength(1000)
  details?: string | null;

  @IsOptional()
  @IsBoolean()
  working?: boolean;

  @IsOptional()
  @ValidateIf(notNull)
  @IsDateString()
  installedOn?: string | null;

  /** false hides it from lists; old records keep it. */
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

/** A farm paper, uploaded first with POST /farm-documents/upload. */
export class CreateDocumentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsIn(Object.keys(DOCUMENT_KINDS))
  kind!: DocumentKind;

  /** The `publicUrl` POST /farm-documents/upload answered. */
  @IsString()
  @MaxLength(500)
  url!: string;

  @IsIn(Object.keys(DOCUMENT_TYPES))
  contentType!: DocumentContentType;

  /** ISO date it runs out (certificates, leases…). */
  @IsOptional()
  @IsDateString()
  expiresOn?: string;

  /** ISO date written on the document itself (report, bill, lab test); left out = the day it was added counts. */
  @IsOptional()
  @IsDateString()
  datedOn?: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;

  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `assetId ${ID_MESSAGE}` })
  assetId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

/** Only sent fields change; null clears. The file itself can't be swapped: delete and add again. */
export class UpdateDocumentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsIn(Object.keys(DOCUMENT_KINDS))
  kind?: DocumentKind;

  @IsOptional()
  @ValidateIf(notNull)
  @IsDateString()
  expiresOn?: string | null;

  /** Date written on the document itself; null clears (the day it was added counts again). */
  @IsOptional()
  @ValidateIf(notNull)
  @IsDateString()
  datedOn?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IdString()
  @Matches(ID_PATTERN, { message: `assetId ${ID_MESSAGE}` })
  assetId?: string | null;

  @IsOptional()
  @ValidateIf(notNull)
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

export class DocumentUploadDto {
  @IsIn(Object.keys(DOCUMENT_TYPES))
  contentType!: DocumentContentType;
}

/** Which zone's plants to list (all zones when left out). */
export class ZonePlantsQueryDto {
  @IsOptional()
  @IdString()
  @Matches(ID_PATTERN, { message: `zoneId ${ID_MESSAGE}` })
  zoneId?: string;
}
