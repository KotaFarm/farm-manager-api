import { AiSpend } from '../../common/ai/ai-spend';
import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ClaudeClient } from '../farm-health/claude.client';
import { AssistController } from './assist.controller';
import { AssistRepository } from './assist.repository';
import { AssistService } from './assist.service';

@Module({
  imports: [AccessModule],
  controllers: [AssistController],
  providers: [AssistService, AssistRepository, ClaudeClient, AiSpend],
  exports: [AssistService],
})
export class AssistModule {}
