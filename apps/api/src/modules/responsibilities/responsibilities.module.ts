import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import {
  AwayPeriodsController,
  HouseholdResponsibilitiesController,
  TaskOccurrencesController,
  TasksController,
} from './api/responsibilities.controller';
import { ResponsibilitiesService } from './application/responsibilities.service';

@Module({
  imports: [IdentityModule, IdempotencyModule, HouseholdsModule],
  controllers: [
    HouseholdResponsibilitiesController,
    TasksController,
    TaskOccurrencesController,
    AwayPeriodsController,
  ],
  providers: [ResponsibilitiesService],
  exports: [ResponsibilitiesService],
})
export class ResponsibilitiesModule {}
