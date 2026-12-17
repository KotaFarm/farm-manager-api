import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { TopUpdatersController, WeeklyCheerCronController, WorkerPushController } from './top-updaters.controller';
import { TopUpdatersRepository } from './top-updaters.repository';
import { TopUpdatersService } from './top-updaters.service';

@Module({
  imports: [AccessModule],
  controllers: [TopUpdatersController, WorkerPushController, WeeklyCheerCronController],
  providers: [TopUpdatersService, TopUpdatersRepository],
})
export class TopUpdatersModule {}
