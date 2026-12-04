import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export class TaskDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  created_by_member_id!: string;

  @ApiProperty({ type: String, minLength: 1, maxLength: 120 })
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, enum: ['ACTIVE', 'ARCHIVED'] })
  status!: 'ACTIVE' | 'ARCHIVED';

  @ApiProperty({ type: String, nullable: true })
  recurrence_rule!: string | null;

  @ApiProperty({ type: String, format: 'date' })
  start_local_date!: string;

  @ApiProperty({ type: String })
  timezone!: string;

  @ApiProperty({ type: String, enum: ['ALL_DAY', 'TIME'] })
  due_mode!: 'ALL_DAY' | 'TIME';

  @ApiProperty({ type: String, nullable: true })
  due_local_time!: string | null;

  @ApiProperty({ type: String, enum: ['ROUND_ROBIN', 'FIXED'] })
  assignment_strategy!: 'ROUND_ROBIN' | 'FIXED';

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  fixed_assignee_member_id!: string | null;

  @ApiProperty({ type: [String], format: 'uuid' })
  rotation_member_ids!: string[];

  @ApiProperty({ type: [Number], maxItems: 3 })
  reminder_offsets_minutes!: number[];

  @ApiProperty({ type: 'integer', minimum: 1 })
  weight!: number;

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  preserved_modified_count?: number;
}

export class CreateTaskRequestDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 120, example: 'Cook household dinner' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/, { message: 'title must contain a non-whitespace character' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'FREQ=DAILY' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(200)
  recurrence_rule?: string | null;

  @ApiProperty({ type: String, format: 'date', example: '2026-08-10' })
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: 'start_local_date must be YYYY-MM-DD' })
  start_local_date!: string;

  @ApiProperty({ type: String, example: 'America/New_York' })
  @IsString()
  @IsTimeZone()
  timezone!: string;

  @ApiProperty({ type: String, enum: ['ALL_DAY', 'TIME'] })
  @IsEnum(['ALL_DAY', 'TIME'])
  due_mode!: 'ALL_DAY' | 'TIME';

  @ApiPropertyOptional({ type: String, nullable: true, example: '19:00' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Matches(LOCAL_TIME_PATTERN, { message: 'due_local_time must use HH:MM or HH:MM:SS' })
  due_local_time?: string | null;

  @ApiProperty({ type: String, enum: ['ROUND_ROBIN', 'FIXED'] })
  @IsEnum(['ROUND_ROBIN', 'FIXED'])
  assignment_strategy!: 'ROUND_ROBIN' | 'FIXED';

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  fixed_assignee_member_id?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  rotation_member_ids?: string[];

  @ApiPropertyOptional({ type: [Number], maxItems: 3 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsInt({ each: true })
  @Min(0, { each: true })
  reminder_offsets_minutes?: number[];
}

export class UpdateTaskRequestDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt()
  @Min(1)
  expected_version!: number;

  @ApiPropertyOptional({ type: String, minLength: 1, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/, { message: 'title must contain a non-whitespace character' })
  title?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(200)
  recurrence_rule?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: 'start_local_date must be YYYY-MM-DD' })
  start_local_date?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @IsTimeZone()
  timezone?: string;

  @ApiPropertyOptional({ type: String, enum: ['ALL_DAY', 'TIME'] })
  @IsOptional()
  @IsEnum(['ALL_DAY', 'TIME'])
  due_mode?: 'ALL_DAY' | 'TIME';

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Matches(LOCAL_TIME_PATTERN, { message: 'due_local_time must use HH:MM or HH:MM:SS' })
  due_local_time?: string | null;

  @ApiPropertyOptional({ type: String, enum: ['ROUND_ROBIN', 'FIXED'] })
  @IsOptional()
  @IsEnum(['ROUND_ROBIN', 'FIXED'])
  assignment_strategy?: 'ROUND_ROBIN' | 'FIXED';

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  fixed_assignee_member_id?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  rotation_member_ids?: string[];

  @ApiPropertyOptional({ type: [Number], maxItems: 3 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsInt({ each: true })
  @Min(0, { each: true })
  reminder_offsets_minutes?: number[];
}

export class TaskOccurrenceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  task_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String })
  task_title!: string;

  @ApiProperty({ type: String, enum: ['ALL_DAY', 'TIME'] })
  due_mode!: 'ALL_DAY' | 'TIME';

  @ApiProperty({ type: String, format: 'date' })
  local_date!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  due_at!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  nominal_assignee_member_id!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  current_assignee_member_id!: string | null;

  @ApiProperty({ type: String, enum: ['SCHEDULED', 'COMPLETED', 'SKIPPED', 'CANCELED'] })
  status!: 'SCHEDULED' | 'COMPLETED' | 'SKIPPED' | 'CANCELED';

  @ApiProperty({ type: Boolean })
  is_overdue!: boolean;

  @ApiProperty({ type: Boolean })
  is_user_modified!: boolean;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  completed_by_member_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  completed_at!: string | null;

  @ApiProperty({ type: String, nullable: true })
  skip_reason!: string | null;

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number;
}

export class SkipOccurrenceRequestDto {
  @ApiPropertyOptional({ type: String, maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class AwayPeriodDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: String, format: 'date' })
  start_date!: string;

  @ApiProperty({ type: String, format: 'date' })
  end_date!: string;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  conflicting_modified_occurrence_ids?: string[];
}

export class CreateAwayPeriodRequestDto {
  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description: 'Defaults to caller membership; OWNER may set for another active member',
  })
  @IsOptional()
  @IsUUID()
  member_id?: string;

  @ApiProperty({ type: String, format: 'date', example: '2026-08-15' })
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: 'start_date must be YYYY-MM-DD' })
  start_date!: string;

  @ApiProperty({ type: String, format: 'date', example: '2026-08-18' })
  @IsString()
  @Matches(LOCAL_DATE_PATTERN, { message: 'end_date must be YYYY-MM-DD' })
  end_date!: string;

  @ApiPropertyOptional({ type: String, maxLength: 300, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(300)
  reason?: string | null;
}
