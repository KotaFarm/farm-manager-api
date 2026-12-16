import { Module } from '@nestjs/common';
import { AiSpend } from '../../common/ai/ai-spend';
import { AccessModule } from '../access/access.module';
import { ClaudeClient } from '../farm-health/claude.client';
import { HarvestsModule } from '../harvests/harvests.module';
import { UploadsModule } from '../uploads/uploads.module';
import { HarvestShareController } from './harvest-share.controller';
import { HarvestShareRepository } from './harvest-share.repository';
import { HarvestShareService } from './harvest-share.service';

@Module({
  imports: [AccessModule, HarvestsModule, UploadsModule],
  controllers: [HarvestShareController],
  providers: [HarvestShareService, HarvestShareRepository, ClaudeClient, AiSpend],
})
export class HarvestShareModule {}
