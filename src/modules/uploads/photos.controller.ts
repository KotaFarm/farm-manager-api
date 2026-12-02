import { Controller, Get, Header, NotFoundException, Query, Redirect } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsNumberString, IsString, MaxLength } from 'class-validator';
import { photoLinkConfig, safePath, validSignature } from '../../common/http/photo-links';
import { UploadsService } from './uploads.service';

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
}

/**
 * Opens one farm photo. Photos are in a private bucket; API answers carry
 * signed links to here (src/common/http/photo-links.ts). No login, because
 * an <img> can't send one: the signature is the permission, and it expires.
 */
@ApiTags('uploads')
@Controller('photos')
export class PhotosController {
  constructor(private readonly uploads: UploadsService) {}

  @Get()
  @Redirect()
  @Header('Cache-Control', 'private, max-age=300')
  async open(@Query() q: PhotoLinkQueryDto, now: number = Date.now()) {
    const cfg = photoLinkConfig();
    const expiry = Number(q.e);
    if (!cfg || !safePath(q.p) || expiry * 1000 < now || !validSignature(cfg, q.p, expiry, q.s)) {
      throw new NotFoundException('This photo link is wrong or has expired. Open the record again for a fresh one.');
    }
    return { url: await this.uploads.viewUrl(q.p), statusCode: 302 };
  }
}
