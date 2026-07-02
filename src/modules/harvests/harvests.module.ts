import { Module } from '@nestjs/common';
import { HarvestsController } from './harvests.controller';
import { PublicHarvestsController } from './public-harvests.controller';
import { HarvestsService } from './harvests.service';
import { HarvestsRepository } from './harvests.repository';
import { CropsModule } from '../crops/crops.module';
import { FarmsModule } from '../farms/farms.module';

@Module({
  imports: [CropsModule, FarmsModule],
  controllers: [HarvestsController, PublicHarvestsController],
  providers: [HarvestsService, HarvestsRepository],
})
export class HarvestsModule {}
