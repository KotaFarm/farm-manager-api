import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';
import { PublicRepository } from './public.repository';
import { PartnerKeyGuard } from './partner-key.guard';

/** The public read-only API (`/v1/public/...`). Kept apart from the app's endpoints. */
@Module({
  controllers: [PublicController],
  providers: [PublicService, PublicRepository, PartnerKeyGuard],
})
export class PublicModule {}
