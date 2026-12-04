import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsISO4217CurrencyCode,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const EXPENSE_CATEGORIES = [
  'RENT',
  'UTILITIES',
  'INTERNET',
  'GROCERIES',
  'HOUSEHOLD_SUPPLIES',
  'DINING_SHARED',
  'TRANSPORT_SHARED',
  'OTHER',
] as const;

export type ExpenseCategoryValue = (typeof EXPENSE_CATEGORIES)[number];

export class ExpenseSplitAllocationInputDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  member_id!: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  amount_minor?: number;

  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  percentage?: number;

  @ApiPropertyOptional({ type: Number, minimum: 0.000001 })
  @IsOptional()
  @IsNumber()
  @Min(0.000001)
  shares?: number;
}

export class ExpenseSplitInputDto {
  @ApiProperty({ type: String, enum: ['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'] })
  @IsEnum(['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'])
  mode!: 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  member_ids?: string[];

  @ApiPropertyOptional({ type: () => [ExpenseSplitAllocationInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExpenseSplitAllocationInputDto)
  allocations?: ExpenseSplitAllocationInputDto[];
}

export class CreateExpenseRequestDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: 200, example: 'Costco groceries' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Matches(/\S/, { message: 'description must contain a non-whitespace character' })
  description!: string;

  @ApiProperty({ type: 'integer', minimum: 1, example: 9000 })
  @IsInt()
  @Min(1)
  amount_minor!: number;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3, example: 'USD' })
  @IsString()
  @IsISO4217CurrencyCode()
  currency!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  payer_member_id!: string;

  @ApiProperty({ type: String, enum: EXPENSE_CATEGORIES })
  @IsEnum(EXPENSE_CATEGORIES)
  category!: ExpenseCategoryValue;

  @ApiProperty({ type: String, format: 'date-time', example: '2026-08-08T18:30:00Z' })
  @IsDateString()
  occurred_at!: string;

  @ApiPropertyOptional({ type: String, maxLength: 1000, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  note?: string | null;

  @ApiProperty({ type: () => ExpenseSplitInputDto })
  @ValidateNested()
  @Type(() => ExpenseSplitInputDto)
  split!: ExpenseSplitInputDto;
}

export class UpdateExpenseRequestDto extends CreateExpenseRequestDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt()
  @Min(1)
  expected_version!: number;
}

export class ExpenseSplitResolvedDto {
  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: 'integer', minimum: 0 })
  amount_minor!: number;

  @ApiProperty({ type: String, nullable: true })
  input_value!: string | null;
}

export class ExpenseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  household_id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  created_by_member_id!: string;

  @ApiProperty({ type: String })
  description!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  amount_minor!: number;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  payer_member_id!: string;

  @ApiProperty({ type: String, enum: EXPENSE_CATEGORIES })
  category!: ExpenseCategoryValue;

  @ApiProperty({ type: String, format: 'date-time' })
  occurred_at!: string;

  @ApiProperty({ type: String, enum: ['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'] })
  split_mode!: 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty({ type: () => [ExpenseSplitResolvedDto] })
  splits!: ExpenseSplitResolvedDto[];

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

export class ExpensePageMetaDto {
  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}

export class ExpenseListResponseDto {
  @ApiProperty({ type: () => [ExpenseDto] })
  items!: ExpenseDto[];

  @ApiProperty({ type: () => ExpensePageMetaDto })
  page!: ExpensePageMetaDto;
}
