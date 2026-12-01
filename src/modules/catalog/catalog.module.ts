import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ActivityTypesController, ZonesController } from './catalog.controllers';
import { CatalogService } from './catalog.service';
import { CatalogRepository } from './catalog.repository';

@Module({
  imports: [AccessModule],
  controllers: [ZonesController, ActivityTypesController],
  exports: [CatalogService],
  providers: [CatalogService, CatalogRepository],
})
export class CatalogModule {}
