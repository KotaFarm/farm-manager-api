import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ActivitiesController, ReportsController } from './activities.controllers';
import { ActivitiesService } from './activities.service';
import { ActivitiesRepository } from './activities.repository';

@Module({
  imports: [AccessModule],
  controllers: [ActivitiesController, ReportsController],
  providers: [ActivitiesService, ActivitiesRepository],
  exports: [ActivitiesService],
})
export class ActivitiesModule {}
