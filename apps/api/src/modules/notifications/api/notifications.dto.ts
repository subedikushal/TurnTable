import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, Matches, ValidateIf } from 'class-validator';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export class NotificationPreferencesDto {
  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: Boolean })
  push_enabled!: boolean;

  @ApiProperty({ type: Boolean })
  task_reminders_enabled!: boolean;

  @ApiProperty({ type: Boolean })
  swap_events_enabled!: boolean;

  @ApiProperty({ type: Boolean })
  expense_events_enabled!: boolean;

  @ApiProperty({ type: Boolean })
  settlement_events_enabled!: boolean;

  @ApiProperty({ type: String, nullable: true, example: '22:00' })
  quiet_hours_start!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '07:30' })
  quiet_hours_end!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  updated_at!: string;
}

export class UpdateNotificationPreferencesRequestDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  push_enabled?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  task_reminders_enabled?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  swap_events_enabled?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  expense_events_enabled?: boolean;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  settlement_events_enabled?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: '22:00' })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @Matches(HHMM_REGEX, { message: 'quiet_hours_start must use HH:MM or HH:MM:SS format' })
  quiet_hours_start?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '07:30' })
  @IsOptional()
  @ValidateIf((_obj, value) => value !== null)
  @Matches(HHMM_REGEX, { message: 'quiet_hours_end must use HH:MM or HH:MM:SS format' })
  quiet_hours_end?: string | null;
}
