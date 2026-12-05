import { AiSpend } from '../../common/ai/ai-spend';
import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ClaudeClient } from './claude.client';
import { FarmHealthController, FarmHealthCronController, FarmReviewController } from './farm-health.controller';
import { FarmHealthRepository } from './farm-health.repository';
import { FarmHealthService } from './farm-health.service';
import { FarmReviewRepository } from './farm-review.repository';
import { FarmReviewService } from './farm-review.service';

@Module({
  imports: [AccessModule],
  controllers: [FarmHealthController, FarmReviewController, FarmHealthCronController],
  providers: [FarmHealthService, FarmHealthRepository, FarmReviewService, FarmReviewRepository, ClaudeClient, AiSpend],
})
export class FarmHealthModule {}
