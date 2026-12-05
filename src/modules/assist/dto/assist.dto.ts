import { IsIn, IsString, Matches, MaxLength } from 'class-validator';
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
