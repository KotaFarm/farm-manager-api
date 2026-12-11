import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { CatalogModule } from '../catalog/catalog.module';
import { CropsModule } from '../crops/crops.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { PlantingsModule } from '../plantings/plantings.module';
import { SalesModule } from '../sales/sales.module';
import { RecordsController } from './records.controller';
import { RecordsRepository } from './records.repository';
import { RecordsService } from './records.service';

@Module({
  imports: [AccessModule, SalesModule, PlantingsModule, CropsModule, CatalogModule, ExpensesModule],
  controllers: [RecordsController],
  providers: [RecordsService, RecordsRepository],
})
export class RecordsModule {}
