import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { WorkersController } from './workers.controller';
import { WorkerAuthController } from './worker-auth.controller';
import { WorkersService } from './workers.service';
import { WorkersRepository } from './workers.repository';

@Module({
  imports: [AccessModule],
  controllers: [WorkersController, WorkerAuthController],
  providers: [WorkersService, WorkersRepository],
  exports: [WorkersService],
})
export class WorkersModule {}
