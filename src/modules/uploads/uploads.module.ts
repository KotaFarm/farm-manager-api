import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsController } from './uploads.controller';
import { PhotosController } from './photos.controller';
import { PhotoSizesService } from './photo-sizes.service';
import { UploadsService } from './uploads.service';
import { DriveCopyRepository } from './drive-copy.repository';
import { DriveCopyService } from './drive-copy.service';

@Module({
  imports: [AccessModule],
  controllers: [UploadsController, PhotosController],
  providers: [UploadsService, PhotoSizesService, DriveCopyService, DriveCopyRepository],
  exports: [UploadsService, PhotoSizesService],
})
export class UploadsModule {}
