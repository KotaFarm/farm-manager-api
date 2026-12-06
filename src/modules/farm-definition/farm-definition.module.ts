import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { UploadsModule } from '../uploads/uploads.module';
import { FarmAssetsController, FarmDocumentsController } from './farm-definition.controllers';
import { FarmDefinitionRepository } from './farm-definition.repository';
import { FarmDefinitionService } from './farm-definition.service';

/** The farm's infrastructure and documents (zones live in the catalog module). */
@Module({
  imports: [AccessModule, UploadsModule],
  controllers: [FarmAssetsController, FarmDocumentsController],
  providers: [FarmDefinitionService, FarmDefinitionRepository],
})
export class FarmDefinitionModule {}
