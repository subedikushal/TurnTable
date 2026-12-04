import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

export class SwapOccurrenceSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  task_id!: string;

  @ApiProperty({ type: String })
  task_title!: string;

  @ApiProperty({ type: String, format: 'date' })
  local_date!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  due_at!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  current_assignee_member_id!: string | null;

  @ApiProperty({ type: String, enum: ['SCHEDULED', 'COMPLETED', 'SKIPPED', 'CANCELED'] })
  status!: 'SCHEDULED' | 'COMPLETED' | 'SKIPPED' | 'CANCELED';
}

export class CreateSwapRequestDto {
  @ApiProperty({ type: String, enum: ['SWAP', 'COVER'] })
  @IsEnum(['SWAP', 'COVER'])
  type!: 'SWAP' | 'COVER';

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  target_member_id!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  target_occurrence_id?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 300, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(300)
  message?: string | null;
}

export class SwapRequestDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, enum: ['SWAP', 'COVER'] })
  type!: 'SWAP' | 'COVER';

  @ApiProperty({ type: String, format: 'uuid' })
  source_occurrence_id!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  target_occurrence_id!: string | null;

  @ApiProperty({ type: String, format: 'uuid' })
  target_member_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  requested_by_member_id!: string;

  @ApiProperty({ type: String, enum: ['PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED', 'EXPIRED'] })
  status!: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELED' | 'EXPIRED';

  @ApiProperty({ type: String, nullable: true })
  message!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  expires_at!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  decided_by_member_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decided_at!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number;

  @ApiProperty({ type: () => SwapOccurrenceSummaryDto })
  source_occurrence!: SwapOccurrenceSummaryDto;

  @ApiProperty({ type: () => SwapOccurrenceSummaryDto, nullable: true })
  target_occurrence!: SwapOccurrenceSummaryDto | null;
}

export class SwapRequestPageMetaDto {
  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}

export class SwapRequestListResponseDto {
  @ApiProperty({ type: () => [SwapRequestDto] })
  items!: SwapRequestDto[];

  @ApiProperty({ type: () => SwapRequestPageMetaDto })
  page!: SwapRequestPageMetaDto;
}
