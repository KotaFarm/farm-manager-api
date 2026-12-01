import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PlantingsController, TreesController } from './plantings.controller';
import { PlantingsRepository } from './plantings.repository';
import { PlantingsService } from './plantings.service';

@Module({
  imports: [AccessModule],
  controllers: [PlantingsController, TreesController],
  exports: [PlantingsService],
  providers: [PlantingsService, PlantingsRepository],
})
export class PlantingsModule {}
