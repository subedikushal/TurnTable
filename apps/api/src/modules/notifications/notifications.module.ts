import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module';
import { HouseholdsModule } from '../households/households.module';
import { NotificationsController } from './api/notifications.controller';
import { NotificationsService } from './application/notifications.service';

@Module({
  imports: [IdentityModule, HouseholdsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
