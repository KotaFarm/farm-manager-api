import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { CropsController } from './crops.controller';
import { CropsService } from './crops.service';
import { CropsRepository } from './crops.repository';

@Module({
  imports: [AccessModule],
  controllers: [CropsController],
  providers: [CropsService, CropsRepository],
  exports: [CropsService],
})
export class CropsModule {}
