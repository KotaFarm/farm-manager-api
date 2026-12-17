import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { AssistModule } from '../assist/assist.module';
import { ActivityTypesController, ZonesController } from './catalog.controllers';
import { CatalogService } from './catalog.service';
import { CatalogRepository } from './catalog.repository';

@Module({
  imports: [AccessModule, AssistModule],
  controllers: [ZonesController, ActivityTypesController],
  exports: [CatalogService],
  providers: [CatalogService, CatalogRepository],
})
export class CatalogModule {}
