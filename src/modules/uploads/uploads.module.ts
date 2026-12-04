import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsController } from './uploads.controller';
import { PhotosController } from './photos.controller';
import { PhotoSizesService } from './photo-sizes.service';
import { UploadsService } from './uploads.service';

@Module({
  imports: [AccessModule],
  controllers: [UploadsController, PhotosController],
  providers: [UploadsService, PhotoSizesService],
  exports: [UploadsService],
})
export class UploadsModule {}
