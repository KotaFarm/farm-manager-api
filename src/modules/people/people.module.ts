import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';
import { PeopleRepository } from './people.repository';

@Module({
  imports: [AccessModule],
  controllers: [PeopleController],
  providers: [PeopleService, PeopleRepository],
})
export class PeopleModule {}
