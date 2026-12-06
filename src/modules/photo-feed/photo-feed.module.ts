import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PhotoFeedController } from './photo-feed.controller';
import { PhotoFeedRepository } from './photo-feed.repository';
import { PhotoFeedService } from './photo-feed.service';

@Module({
  imports: [AccessModule],
  controllers: [PhotoFeedController],
  providers: [PhotoFeedService, PhotoFeedRepository],
  exports: [PhotoFeedService],
})
export class PhotoFeedModule {}
