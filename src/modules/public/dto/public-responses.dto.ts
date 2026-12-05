import { ApiProperty } from '@nestjs/swagger';
import { CropCategory, HarvestQuality, TreeHealth } from '@prisma/client';

/*
 * Answer shapes of the public API, for its OpenAPI docs (/v1/public/docs).
 * Outside sites build on these: add fields, never rename or remove one.
 * `docs/public-openapi.json` is the committed copy CI compares against.
 */

export class PublicFarmDto {
  /** The farm's short name, as in the URL. */
  slug!: string;
  name!: string;
  /** IANA time zone of the farm, e.g. Asia/Kolkata. */
  timezone!: string;
  /** Day of the first logged harvest (YYYY-MM-DD), or null before any. */
  trackingSince!: string | null;
}

export class PublicCropRefDto {
  /** Crop id (digits, as a string). */
  id!: string;
  name!: string;
  @ApiProperty({ enum: CropCategory, enumName: 'CropCategory' })
  category!: CropCategory;
}

export class PublicPhotoDto {
  /** Signed link; expires after about a week, so fetch again rather than storing it. */
  url!: string;
  caption!: string | null;
}

export class PublicHarvestDto {
  /** Harvest id (digits, as a string). */
  id!: string;
  /** Harvest day (YYYY-MM-DD). */
  date!: string;
  crop!: PublicCropRefDto;
  weightKg!: number;
  @ApiProperty({ enum: HarvestQuality, enumName: 'HarvestQuality', nullable: true })
  grade!: HarvestQuality | null;
  photos!: PublicPhotoDto[];
}

export class PublicHarvestPageDto {
  data!: PublicHarvestDto[];
  /** Pass back as `cursor` for the next page; null when there is none. */
  nextCursor!: string | null;
}

export class PublicSummaryGroupDto {
  /** Crop id, or the month (YYYY-MM). */
  key!: string;
  /** Crop name, or the month (YYYY-MM). */
  label!: string;
  weightKg!: number;
  /** Logged harvests (the baseline adds kilograms, not harvests). */
  count!: number;
}

export class PublicSummaryTotalsDto {
  /** All kilograms, the pre-tracking baseline included (all-time summaries only). */
  weightKg!: number;
  count!: number;
  /** Kilograms harvested before entries were logged one by one (0 for dated summaries). */
  baselineKg!: number;
}

export class PublicHarvestSummaryDto {
  @ApiProperty({ enum: ['crop', 'month'] })
  groupBy!: 'crop' | 'month';
  from!: string | null;
  to!: string | null;
  totals!: PublicSummaryTotalsDto;
  groups!: PublicSummaryGroupDto[];
}

export class PublicCropDto {
  id!: string;
  name!: string;
  /** Local (Hindi) name, if any. */
  localName!: string | null;
  @ApiProperty({ enum: CropCategory, enumName: 'CropCategory' })
  category!: CropCategory;
  /** One public line about the crop, if the farm wrote one. */
  description!: string | null;
}

export class PublicCropListDto {
  data!: PublicCropDto[];
}

export class PublicAvailabilityDto {
  crop!: PublicCropRefDto;
  /** Local (Hindi) name, if any. */
  localName!: string | null;
  /** One public line about the crop, if the farm wrote one. */
  description!: string | null;
  /** AVAILABLE: in stock. LOW: a little left. UNAVAILABLE: none for sale now. */
  @ApiProperty({ enum: ['AVAILABLE', 'LOW', 'UNAVAILABLE'], enumName: 'StockStatus' })
  status!: 'AVAILABLE' | 'LOW' | 'UNAVAILABLE';
  /** true when the farm set the status by hand rather than from its harvests. */
  manual!: boolean;
  /** Days a picking stays sellable: harvests this recent count as stock. */
  shelfLifeDays!: number;
  /** Day of the crop's last harvest (YYYY-MM-DD), or null if never. */
  lastHarvestDate!: string | null;
  /** The newest harvest photo from within the shelf life, if any. */
  photo!: PublicPhotoDto | null;
}

export class PublicAvailabilityListDto {
  /** The farm's own day (YYYY-MM-DD) the status is for. */
  asOf!: string;
  /** Crops for sale (not forest trees), by name. */
  data!: PublicAvailabilityDto[];
}

export class PublicTreePhotoDto {
  /** Signed link; expires after about a week, so fetch again rather than storing it. */
  url!: string;
  /** What the photo shows: "Full", "Trunk", "Leaves" or "Extra" for the four tree-check photos. */
  caption!: string | null;
  /** When the photo was taken (ISO 8601), if known. */
  takenAt!: string | null;
}

export class PublicTreeCheckDto {
  /** Check id (digits, as a string). */
  id!: string;
  /** Check day (YYYY-MM-DD). */
  date!: string;
  photos!: PublicTreePhotoDto[];
}

export class PublicTreeDto {
  /** Tree id (digits, as a string). */
  id!: string;
  /** The tree's tag, e.g. "S-001". */
  tag!: string;
  crop!: PublicCropRefDto;
  /** The field it grows in, if known. */
  zone!: string | null;
  @ApiProperty({ enum: TreeHealth, enumName: 'TreeHealth', nullable: true })
  health!: TreeHealth | null;
  /** Day it was tagged (YYYY-MM-DD), if known. */
  taggedDate!: string | null;
  /** Checks, newest first. */
  checks!: PublicTreeCheckDto[];
}

export class PublicTreeListDto {
  /** Trees by tag. */
  data!: PublicTreeDto[];
}
