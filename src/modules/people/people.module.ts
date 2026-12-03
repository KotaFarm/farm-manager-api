import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { WorkersModule } from '../workers/workers.module';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';
import { PeopleRepository } from './people.repository';

@Module({
  imports: [AccessModule, WorkersModule],
  controllers: [PeopleController],
  providers: [PeopleService, PeopleRepository],
})
export class PeopleModule {}
