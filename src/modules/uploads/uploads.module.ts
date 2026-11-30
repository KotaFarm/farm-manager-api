import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

@Module({
  imports: [AccessModule],
  controllers: [UploadsController],
  providers: [UploadsService],
})
export class UploadsModule {}
