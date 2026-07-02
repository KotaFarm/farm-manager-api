import { Module } from '@nestjs/common';
import { CropsController } from './crops.controller';
import { CropsService } from './crops.service';
import { CropsRepository } from './crops.repository';
import { FarmsModule } from '../farms/farms.module';

@Module({
  imports: [FarmsModule],
  controllers: [CropsController],
  providers: [CropsService, CropsRepository],
  exports: [CropsService],
})
export class CropsModule {}
