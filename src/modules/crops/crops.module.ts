import { Module } from '@nestjs/common';
import { CropsService } from './crops.service';
import { CropsRepository } from './crops.repository';

@Module({ providers: [CropsService, CropsRepository], exports: [CropsService] })
export class CropsModule {}
