import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { MAX_TELL_CHARS } from '../tell-work.logic';
import { IMAGE_TYPES, type ImageType } from '../assist.logic';

/**
 * Largest photo accepted, as base64 characters (~640 KB of image). The app
 * sends a 1024 px JPEG (~150–300 KB); the request must stay under the
 * server's 1 MB body limit.
 */
export const MAX_IMAGE_CHARS = 900_000;

export class HarvestPhotoDto {
  /** The photo, base64 (no `data:` prefix). Not stored: only read and passed to Claude. */
  @IsString()
  @MaxLength(MAX_IMAGE_CHARS)
  @Matches(/^[A-Za-z0-9+/]+={0,2}$/, { message: 'image must be base64' })
  image!: string;

  /** The photo's type. */
  @IsIn(IMAGE_TYPES)
  mediaType!: ImageType;
}

export class AssistStatusDto {
  /** Whether Claude's help on forms is on for this farm. */
  on!: boolean;
}

export class HarvestPhotoReadDto {
  /** The weight on the scale, null when it couldn't be read for sure. */
  kg!: number | null;
  /** The crop on the scale (one of the farm's crops), null when unsure. */
  cropId!: string | null;
}

export class TellWorkDto {
  /** What was said or typed about the work (Hindi, English or both). Not stored: only passed to Claude. */
  @IsString()
  @MinLength(2)
  @MaxLength(MAX_TELL_CHARS)
  text!: string;
}

export class WorkLineReadDto {
  activityTypeId!: string;
  /** The field, null when not said. */
  zoneId!: string | null;
  workerCount!: number;
  hoursEach!: number;
}

export class WorkReadDto {
  /** The day the work was done (YYYY-MM-DD, last 30 days), null when not said. */
  date!: string | null;
  /** The registered worker who did it all alone, else null. */
  workerId!: string | null;
  /** A person named who isn't a registered worker (temp hire), else null. */
  otherWorker!: string | null;
  /** One per work type and field; only work types of this farm. */
  lines!: WorkLineReadDto[];
  /** Anything said that doesn't fit the form. */
  note!: string | null;
}
