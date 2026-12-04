import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import { SettlementsModule } from '../settlements/settlements.module';
import { AnalyticsController } from './api/analytics.controller';
import { AnalyticsService } from './application/analytics.service';

@Module({
  imports: [IdentityModule, HouseholdsModule, SettlementsModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
