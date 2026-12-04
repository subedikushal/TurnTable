import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import { ActivityController } from './api/activity.controller';
import { ActivityService } from './application/activity.service';

@Module({
  imports: [IdentityModule, HouseholdsModule],
  controllers: [ActivityController],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
