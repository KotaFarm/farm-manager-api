import { Module } from '@nestjs/common';
import { FarmsService } from './farms.service';
import { FarmsRepository } from './farms.repository';

@Module({ providers: [FarmsService, FarmsRepository], exports: [FarmsService] })
export class FarmsModule {}
