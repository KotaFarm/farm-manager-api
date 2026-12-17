import { Controller, Get, NotFoundException, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumberString, IsOptional, IsString, MaxLength } from 'class-validator';
import type { FastifyReply } from 'fastify';
import { photoLinkConfig, safePath, validSignature } from '../../common/http/photo-links';
import { PHOTO_SIZES, PhotoSizesService, SIZE_SPECS, type PhotoSize } from './photo-sizes.service';
import { UploadsService, isPdfPath } from './uploads.service';
import { isVideoPath } from '../../common/utils/videos';

export class PhotoLinkQueryDto {
  /** Storage path inside the bucket ("<farm id>/…"). */
  @IsString()
  @MaxLength(300)
  p!: string;

  /** Expiry, unix seconds. */
  @IsNumberString()
  e!: string;

  /** The API's signature for this path and expiry. */
  @IsString()
  @MaxLength(64)
  s!: string;

  /** Smaller copy: 400 (tiles), 1280 (full screen, WebP), 1024 (the weekly farm report) or 1600 (full screen in older apps) pixels. Leave out for the original. */
  @IsOptional()
  @IsIn(PHOTO_SIZES)
  w?: PhotoSize;
}

/**
 * Opens one farm photo. Photos are in a private bucket; API answers carry
 * signed links to here (src/common/http/photo-links.ts). No login, because
 * an <img> can't send one: the signature is the permission, and it expires.
 *
 * With `w`, the answer is a small copy of the image itself
 * (PhotoSizesService), cached until the link expires by the phone and by
 * Vercel's edge (`public, s-maxage`: the signed address is the only key to
 * it, and it never shows other content), so a repeat ask, from anyone near
 * the same edge, never reaches the function in Mumbai. Without
 * it (or if the photo can't be shrunk), a redirect to a 10-minute storage link:
 * that is also how videos play (`<farmId>/videos/…`; asking a video for `w`
 * is 404, so an image tile never downloads one).
 */
@ApiTags('uploads')
@Controller('photos')
export class PhotosController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly sizes: PhotoSizesService,
  ) {}

  @Get()
  async open(@Query() q: PhotoLinkQueryDto, @Res() reply: FastifyReply, now: number = Date.now()) {
    const cfg = photoLinkConfig();
    const expiry = Number(q.e);
    if (!cfg || !safePath(q.p) || expiry * 1000 < now || !validSignature(cfg, q.p, expiry, q.s)) {
      throw new NotFoundException('This photo link is wrong or has expired. Open the record again for a fresh one.');
    }
    // A video has no small copy: reading it to shrink would download it whole (egress) for nothing.
    if (q.w && isVideoPath(q.p)) throw new NotFoundException('A video has no small copy. Open it without w to play it.');
    // A PDF (an expense invoice, a farm document) is never an image: open it as it is.
    if (q.w && isPdfPath(q.p)) throw new NotFoundException('A PDF has no small copy. Open it without w.');
    const small = q.w ? await this.sizes.sized(q.p, q.w) : null;
    if (small) {
      // The link (and so this address) never shows other content; keep it until it expires.
      const keep = Math.max(0, Math.floor(expiry - now / 1000));
      return reply
        .header('Content-Type', SIZE_SPECS[q.w!].type)
        .header('Cache-Control', `public, max-age=${keep}, s-maxage=${keep}, immutable`)
        .send(small);
    }
    return reply.header('Cache-Control', 'private, max-age=300').redirect(await this.uploads.viewUrl(q.p), 302);
  }
}
