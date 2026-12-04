import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { FARM_HEADER } from '../../common/http/farm-header';
import { IsIn } from 'class-validator';
import { CurrentFarm } from '../../common/decorators/farm-context.decorator';
import type { FarmContext } from '../../common/auth/principal';
import { FarmAccessGuard } from '../access/farm-access.guard';
import { Can } from '../../common/decorators/can.decorator';
import { PHOTO_TYPES, type PhotoContentType, UploadsService } from './uploads.service';

export class PhotoUploadDto {
  @IsIn(Object.keys(PHOTO_TYPES))
  contentType!: PhotoContentType;
}

@ApiTags('uploads')
@ApiBearerAuth()
@ApiHeader(FARM_HEADER)
@UseGuards(FarmAccessGuard)
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  /** Get a signed URL to upload one photo for a field entry. Photos only go on field records. */
  @Can('field:write')
  @Post('photo')
  @HttpCode(200)
  photo(@CurrentFarm() farm: FarmContext, @Body() dto: PhotoUploadDto) {
    return this.uploads.createPhotoUpload(farm.farmId, dto.contentType);
  }
}
