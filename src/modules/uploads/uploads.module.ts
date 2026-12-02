import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsController } from './uploads.controller';
import { PhotosController } from './photos.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [AccessModule],
  controllers: [UploadsController, PhotosController],
  providers: [UploadsService],
})
export class UploadsModule {}
