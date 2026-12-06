import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { WorkersController } from './workers.controller';
import { WorkerAuthController } from './worker-auth.controller';
import { WorkersService } from './workers.service';
import { WorkersRepository } from './workers.repository';
import { CodeLoginService } from './code-login.service';
import { LoginCodesRepository } from './login-codes.repository';
import { FirebasePhone } from '../../common/auth/firebase-phone';

@Module({
  imports: [AccessModule],
  controllers: [WorkersController, WorkerAuthController],
  providers: [WorkersService, WorkersRepository, CodeLoginService, LoginCodesRepository, FirebasePhone],
  exports: [WorkersService],
})
export class WorkersModule {}
