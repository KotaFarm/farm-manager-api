import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CropsModule } from '../crops/crops.module';
import { PlantingsModule } from '../plantings/plantings.module';
import { SalesModule } from '../sales/sales.module';
import { RecordsController } from './records.controller';
import { RecordsService } from './records.service';

@Module({
  imports: [AccessModule, SalesModule, PlantingsModule, CropsModule, CatalogModule],
  controllers: [RecordsController],
  providers: [RecordsService],
})
export class RecordsModule {}
