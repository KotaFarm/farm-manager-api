import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { HarvestReportsController, HarvestsController } from './harvests.controller';
import { HarvestsService } from './harvests.service';
import { HarvestsRepository } from './harvests.repository';
import { CropsModule } from '../crops/crops.module';

@Module({
  imports: [AccessModule, NotificationsModule, CropsModule],
  controllers: [HarvestsController, HarvestReportsController],
  providers: [HarvestsService, HarvestsRepository],
  exports: [HarvestsService, HarvestsRepository],
})
export class HarvestsModule {}
