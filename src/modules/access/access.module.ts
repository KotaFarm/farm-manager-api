import { Module } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { WorkerTokenService } from '../../common/auth/worker-token.service';
import { FarmsModule } from '../farms/farms.module';
import { AccessRepository } from './access.repository';
import { FarmAccessGuard } from './farm-access.guard';

/**
 * Everything FarmAccessGuard needs. Import this module in any feature
 * module whose controllers use @UseGuards(FarmAccessGuard).
 */
@Module({
  imports: [FarmsModule],
  providers: [AccessRepository, WorkerTokenService, JwtAuthGuard, FarmAccessGuard],
  exports: [AccessRepository, WorkerTokenService, JwtAuthGuard, FarmAccessGuard, FarmsModule],
})
export class AccessModule {}
