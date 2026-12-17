import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { FarmsModule } from './modules/farms/farms.module';
import { AuthModule } from './modules/auth/auth.module';
import { CropsModule } from './modules/crops/crops.module';
import { HarvestsModule } from './modules/harvests/harvests.module';
import { HealthModule } from './modules/health/health.module';
import { WorkersModule } from './modules/workers/workers.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ActivitiesModule } from './modules/activities/activities.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { SalesModule } from './modules/sales/sales.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { PlantingsModule } from './modules/plantings/plantings.module';
import { PeopleModule } from './modules/people/people.module';
import { RecordsModule } from './modules/records/records.module';
import { PhotoFeedModule } from './modules/photo-feed/photo-feed.module';
import { PublicModule } from './modules/public/public.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { FarmSetupModule } from './modules/farm-setup/farm-setup.module';
import { FarmDefinitionModule } from './modules/farm-definition/farm-definition.module';
import { FarmHealthModule } from './modules/farm-health/farm-health.module';
import { UsageModule } from './modules/usage/usage.module';
import { AssistModule } from './modules/assist/assist.module';
import { HarvestShareModule } from './modules/harvest-share/harvest-share.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { TopUpdatersModule } from './modules/top-updaters/top-updaters.module';
import { TodayModule } from './modules/today/today.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    FarmsModule,
    FarmSetupModule,
    FarmDefinitionModule,
    AuthModule,
    CropsModule,
    HarvestsModule,
    WorkersModule,
    CatalogModule,
    ActivitiesModule,
    UploadsModule,
    SalesModule,
    ExpensesModule,
    PlantingsModule,
    PeopleModule,
    RecordsModule,
    PhotoFeedModule,
    PublicModule,
    NotificationsModule,
    FarmHealthModule,
    UsageModule,
    AssistModule,
    HarvestShareModule,
    TasksModule,
    TopUpdatersModule,
    TodayModule,
    HealthModule,
  ],
})
export class AppModule {}
