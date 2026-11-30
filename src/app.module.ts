import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { FarmsModule } from './modules/farms/farms.module';
import { AuthModule } from './modules/auth/auth.module';
import { CropsModule } from './modules/crops/crops.module';
import { HarvestsModule } from './modules/harvests/harvests.module';
import { HealthController } from './modules/health/health.controller';
import { WorkersModule } from './modules/workers/workers.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ActivitiesModule } from './modules/activities/activities.module';
import { UploadsModule } from './modules/uploads/uploads.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    FarmsModule,
    AuthModule,
    CropsModule,
    HarvestsModule,
    WorkersModule,
    CatalogModule,
    ActivitiesModule,
    UploadsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
