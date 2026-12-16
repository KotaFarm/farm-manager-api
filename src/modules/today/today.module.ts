import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ActivitiesModule } from '../activities/activities.module';
import { HarvestsModule } from '../harvests/harvests.module';
import { PhotoFeedModule } from '../photo-feed/photo-feed.module';
import { PlantingsModule } from '../plantings/plantings.module';
import { SalesModule } from '../sales/sales.module';
import { TasksModule } from '../tasks/tasks.module';
import { TodayController } from './today.controller';
import { TodayService } from './today.service';

@Module({
  imports: [AccessModule, HarvestsModule, ActivitiesModule, TasksModule, PhotoFeedModule, PlantingsModule, SalesModule],
  controllers: [TodayController],
  providers: [TodayService],
})
export class TodayModule {}
