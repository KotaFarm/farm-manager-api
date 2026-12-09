import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsModule } from '../uploads/uploads.module';
import { FarmAssetsController, FarmDocumentsController, ZonePlantsController } from './farm-definition.controllers';
import { FarmDefinitionRepository } from './farm-definition.repository';
import { FarmDefinitionService } from './farm-definition.service';

/** The farm's infrastructure, documents and what is planted in its zones (zones live in the catalog module). */
@Module({
  imports: [AccessModule, UploadsModule],
  controllers: [FarmAssetsController, FarmDocumentsController, ZonePlantsController],
  providers: [FarmDefinitionService, FarmDefinitionRepository],
})
export class FarmDefinitionModule {}
