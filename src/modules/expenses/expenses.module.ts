import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { ExpenseReportsController, ExpensesController } from './expenses.controller';
import { ExpensesRepository } from './expenses.repository';
import { ExpensesService } from './expenses.service';

@Module({
  imports: [AccessModule],
  controllers: [ExpensesController, ExpenseReportsController],
  exports: [ExpensesService],
  providers: [ExpensesService, ExpensesRepository],
})
export class ExpensesModule {}
