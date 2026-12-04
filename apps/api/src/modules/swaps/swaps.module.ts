import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import {
  HouseholdSwapsController,
  OccurrenceSwapsController,
  SwapDecisionsController,
} from './api/swaps.controller';
import { SwapsService } from './application/swaps.service';

@Module({
  imports: [IdentityModule, IdempotencyModule, HouseholdsModule],
  controllers: [OccurrenceSwapsController, HouseholdSwapsController, SwapDecisionsController],
  providers: [SwapsService],
  exports: [SwapsService],
})
export class SwapsModule {}
