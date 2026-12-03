import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { FarmSetupController } from './farm-setup.controller';
import { FarmSetupRepository } from './farm-setup.repository';
import { FarmSetupService } from './farm-setup.service';

/** Setting up a new farm and keeping its profile. */
@Module({
  imports: [AccessModule],
  controllers: [FarmSetupController],
  providers: [FarmSetupService, FarmSetupRepository],
})
export class FarmSetupModule {}
