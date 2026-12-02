import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CustomersController, SalesController, SalesReportsController } from './sales.controller';
import { SalesRepository } from './sales.repository';
import { SalesService } from './sales.service';

@Module({
  imports: [AccessModule, NotificationsModule],
  controllers: [SalesController, CustomersController, SalesReportsController],
  exports: [SalesService],
  providers: [SalesService, SalesRepository],
})
export class SalesModule {}
