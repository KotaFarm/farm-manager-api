import { Module } from '@nestjs/common';
import { AiSpend } from '../../common/ai/ai-spend';
import { AccessModule } from '../access/access.module';
import { ClaudeClient } from '../farm-health/claude.client';
import { PhotoAiService } from './photo-ai.service';
import { PhotoLabelsRepository } from './photo-labels.repository';
import { PhotoLabelsService } from './photo-labels.service';
import { PhotoFeedController, PhotoLabelsCronController } from './photo-feed.controller';
import { PhotoFeedRepository } from './photo-feed.repository';
import { PhotoFeedService } from './photo-feed.service';

@Module({
  imports: [AccessModule],
  controllers: [PhotoFeedController, PhotoLabelsCronController],
  providers: [PhotoFeedService, PhotoFeedRepository, PhotoLabelsService, PhotoLabelsRepository, PhotoAiService, ClaudeClient, AiSpend],
  exports: [PhotoFeedService],
})
export class PhotoFeedModule {}
