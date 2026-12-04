import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import { ExpensesController, HouseholdExpensesController } from './api/expenses.controller';
import { ExpensesService } from './application/expenses.service';

@Module({
  imports: [IdentityModule, IdempotencyModule, HouseholdsModule],
  controllers: [HouseholdExpensesController, ExpensesController],
  providers: [ExpensesService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
