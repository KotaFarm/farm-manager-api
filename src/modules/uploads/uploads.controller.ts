import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IsIn, IsString, MaxLength } from 'class-validator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { Can } from '../../common/decorators/can.decorator';
import { PHOTO_TYPES, type PhotoContentType, UploadsService } from './uploads.service';
import { DriveCopyService } from './drive-copy.service';

export class PhotoUploadDto {
  @IsIn(Object.keys(PHOTO_TYPES))
  contentType!: PhotoContentType;
}

export class DriveOriginalDto {
  /** The photo's address as saved on its entry (the `publicUrl` from POST /v1/uploads/photo). */
  @IsString()
  @MaxLength(500)
  url!: string;

  /** The original's type (the phone's camera file, before it was shrunk). */
  @IsIn(Object.keys(PHOTO_TYPES))
  contentType!: PhotoContentType;
}

@ApiTags('uploads')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly uploads: UploadsService,
    private readonly drive: DriveCopyService,
  ) {}

  /** Get a signed URL to upload one photo for a field entry. Photos only go on field records. */
  @Can('field:write')
  @Post('photo')
  @HttpCode(200)
  photo(@CurrentFarm() farm: FarmContext, @Body() dto: PhotoUploadDto) {
    return this.uploads.createPhotoUpload(farm.farmId, dto.contentType);
  }

  /**
   * A one-file ticket to send a saved photo's full-size original to the
   * farm's Google Drive (the AppSheet photo folders). The phone posts the
   * file to `uploadUrl` with the ticket; 503 DRIVE_OFF when not set up.
   */
  @Can('field:write')
  @Post('drive-original')
  @HttpCode(200)
  driveOriginal(@CurrentFarm() farm: FarmContext, @Body() dto: DriveOriginalDto) {
    return this.drive.ticket(farm.farmId, dto.url, dto.contentType);
  }
}
