import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import {
  HouseholdSettlementsController,
  SettlementsController,
} from './api/settlements.controller';
import { SettlementsService } from './application/settlements.service';

@Module({
  imports: [IdentityModule, IdempotencyModule, HouseholdsModule],
  controllers: [HouseholdSettlementsController, SettlementsController],
  providers: [SettlementsService],
  exports: [SettlementsService],
})
export class SettlementsModule {}
