import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { HarvestReportsController, HarvestsController } from './harvests.controller';
import { PublicHarvestsController } from './public-harvests.controller';
import { HarvestsService } from './harvests.service';
import { HarvestsRepository } from './harvests.repository';
import { CropsModule } from '../crops/crops.module';

@Module({
  imports: [AccessModule, CropsModule],
  controllers: [HarvestsController, HarvestReportsController, PublicHarvestsController],
  providers: [HarvestsService, HarvestsRepository],
})
export class HarvestsModule {}
