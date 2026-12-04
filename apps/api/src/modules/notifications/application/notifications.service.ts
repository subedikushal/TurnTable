import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { HouseholdAuthorizationService } from '../../households/application/household-authorization.service';
import type {
  NotificationPreferencesDto,
  UpdateNotificationPreferencesRequestDto,
} from '../api/notifications.dto';

function parseTimeToDate(value: string): Date {
  const parts = value.split(':');
  const hour = Number(parts[0] ?? '0');
  const minute = Number(parts[1] ?? '0');
  const second = Number(parts[2] ?? '0');
  return new Date(Date.UTC(1970, 0, 1, hour, minute, second));
}

function formatTime(value: Date | null): string | null {
  if (!value) return null;
  const hh = String(value.getUTCHours()).padStart(2, '0');
  const mm = String(value.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
  ) {}

  async getPreferences(
    actorUserId: string,
    householdId: string,
  ): Promise<NotificationPreferencesDto> {
    const member = await this.authorization.requireActiveMembership(actorUserId, householdId);
    const prefs = await this.prisma.notificationPreference.upsert({
      where: { memberId: member.membershipId },
      create: { memberId: member.membershipId },
      update: {},
    });
    return this.map(householdId, prefs);
  }

  async updatePreferences(
    actorUserId: string,
    householdId: string,
    body: UpdateNotificationPreferencesRequestDto,
  ): Promise<NotificationPreferencesDto> {
    const member = await this.authorization.requireActiveMembership(actorUserId, householdId);
    const existing = await this.prisma.notificationPreference.upsert({
      where: { memberId: member.membershipId },
      create: { memberId: member.membershipId },
      update: {},
    });

    const nextStart =
      body.quiet_hours_start !== undefined
        ? body.quiet_hours_start === null
          ? null
          : parseTimeToDate(body.quiet_hours_start)
        : existing.quietHoursStart;
    const nextEnd =
      body.quiet_hours_end !== undefined
        ? body.quiet_hours_end === null
          ? null
          : parseTimeToDate(body.quiet_hours_end)
        : existing.quietHoursEnd;

    if ((nextStart === null) !== (nextEnd === null)) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'quiet_hours_start and quiet_hours_end must both be set or both cleared',
        errors: [{ field: 'quiet_hours_start', reason: 'incomplete_quiet_hours' }],
      });
    }

    const updated = await this.prisma.notificationPreference.update({
      where: { memberId: member.membershipId },
      data: {
        ...(body.push_enabled !== undefined ? { pushEnabled: body.push_enabled } : {}),
        ...(body.task_reminders_enabled !== undefined
          ? { taskRemindersEnabled: body.task_reminders_enabled }
          : {}),
        ...(body.swap_events_enabled !== undefined
          ? { swapEventsEnabled: body.swap_events_enabled }
          : {}),
        ...(body.expense_events_enabled !== undefined
          ? { expenseEventsEnabled: body.expense_events_enabled }
          : {}),
        ...(body.settlement_events_enabled !== undefined
          ? { settlementEventsEnabled: body.settlement_events_enabled }
          : {}),
        quietHoursStart: nextStart,
        quietHoursEnd: nextEnd,
      },
    });
    return this.map(householdId, updated);
  }

  private map(
    householdId: string,
    prefs: {
      memberId: string;
      pushEnabled: boolean;
      taskRemindersEnabled: boolean;
      swapEventsEnabled: boolean;
      expenseEventsEnabled: boolean;
      settlementEventsEnabled: boolean;
      quietHoursStart: Date | null;
      quietHoursEnd: Date | null;
      updatedAt: Date;
    },
  ): NotificationPreferencesDto {
    return {
      member_id: prefs.memberId,
      household_id: householdId,
      push_enabled: prefs.pushEnabled,
      task_reminders_enabled: prefs.taskRemindersEnabled,
      swap_events_enabled: prefs.swapEventsEnabled,
      expense_events_enabled: prefs.expenseEventsEnabled,
      settlement_events_enabled: prefs.settlementEventsEnabled,
      quiet_hours_start: formatTime(prefs.quietHoursStart),
      quiet_hours_end: formatTime(prefs.quietHoursEnd),
      updated_at: prefs.updatedAt.toISOString(),
    };
  }
}
