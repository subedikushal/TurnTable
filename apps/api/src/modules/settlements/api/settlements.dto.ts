import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsInt,
  IsISO4217CurrencyCode,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class MemberBalanceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: String })
  display_name!: string;

  @ApiProperty({ type: String, enum: ['ACTIVE', 'LEFT', 'REMOVED'] })
  status!: 'ACTIVE' | 'LEFT' | 'REMOVED';

  @ApiProperty({ type: 'integer' })
  paid_minor!: number;

  @ApiProperty({ type: 'integer' })
  allocated_minor!: number;

  @ApiProperty({ type: 'integer' })
  settlements_paid_minor!: number;

  @ApiProperty({ type: 'integer' })
  settlements_received_minor!: number;

  @ApiProperty({ type: 'integer' })
  net_minor!: number;
}

export class BalancesResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  as_of!: string;

  @ApiProperty({ type: 'integer' })
  my_net_minor!: number;

  @ApiProperty({ type: () => [MemberBalanceDto] })
  member_nets!: MemberBalanceDto[];
}

export class SettlementSuggestionDto {
  @ApiProperty({ type: String, format: 'uuid' })
  payer_member_id!: string;

  @ApiProperty({ type: String })
  payer_display_name!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  receiver_member_id!: string;

  @ApiProperty({ type: String })
  receiver_display_name!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  amount_minor!: number;
}

export class SettlementSuggestionsResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  as_of!: string;

  @ApiProperty({ type: () => [SettlementSuggestionDto] })
  suggestions!: SettlementSuggestionDto[];
}

export class CreateSettlementRequestDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  payer_member_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  receiver_member_id!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt()
  @Min(1)
  amount_minor!: number;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3, example: 'USD' })
  @IsString()
  @IsISO4217CurrencyCode()
  currency!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  @IsDateString()
  settled_at!: string;

  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SettlementDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  payer_member_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  receiver_member_id!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  amount_minor!: number;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  settled_at!: string;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty({ type: String, format: 'uuid' })
  created_by_member_id!: string;

  @ApiProperty({ type: String, enum: ['ACTIVE', 'VOIDED'] })
  status!: 'ACTIVE' | 'VOIDED';

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voided_at!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  voided_by_member_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  created_at!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number;
}

export class SettlementPageMetaDto {
  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}

export class SettlementListResponseDto {
  @ApiProperty({ type: () => [SettlementDto] })
  items!: SettlementDto[];

  @ApiProperty({ type: () => SettlementPageMetaDto })
  page!: SettlementPageMetaDto;
}
