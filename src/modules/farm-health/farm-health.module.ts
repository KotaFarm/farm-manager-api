import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ClaudeClient } from './claude.client';
import { FarmHealthController, FarmHealthCronController } from './farm-health.controller';
import { FarmHealthRepository } from './farm-health.repository';
import { FarmHealthService } from './farm-health.service';

@Module({
  imports: [AccessModule],
  controllers: [FarmHealthController, FarmHealthCronController],
  providers: [FarmHealthService, FarmHealthRepository, ClaudeClient],
})
export class FarmHealthModule {}
