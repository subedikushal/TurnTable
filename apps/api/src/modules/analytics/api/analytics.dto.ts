import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsKpisDto {
  @ApiProperty({ type: 'integer' })
  household_spend_minor!: number;

  @ApiProperty({ type: 'integer' })
  prior_household_spend_minor!: number;

  @ApiProperty({ type: 'integer' })
  spend_delta_minor!: number;

  @ApiProperty({ type: Number, nullable: true })
  spend_delta_pct!: number | null;

  @ApiProperty({ type: 'integer' })
  my_allocated_minor!: number;

  @ApiProperty({ type: 'integer' })
  my_fronted_minor!: number;

  @ApiProperty({ type: 'integer' })
  my_current_net_minor!: number;

  @ApiProperty({ type: 'integer' })
  completed_tasks_count!: number;

  @ApiProperty({ type: 'integer' })
  on_time_count!: number;

  @ApiProperty({ type: 'integer' })
  late_count!: number;

  @ApiProperty({ type: 'integer' })
  overdue_current_count!: number;

  @ApiProperty({ type: Number, nullable: true })
  on_time_rate!: number | null;
}

export class ExpenseTrendPointDto {
  @ApiProperty({ type: String })
  bucket_key!: string;

  @ApiProperty({ type: String })
  label!: string;

  @ApiProperty({ type: 'integer' })
  amount_minor!: number;

  @ApiProperty({ type: 'integer' })
  count!: number;
}

export class ExpenseCategoryBreakdownDto {
  @ApiProperty({ type: String })
  category!: string;

  @ApiProperty({ type: 'integer' })
  amount_minor!: number;

  @ApiProperty({ type: Number })
  share!: number;

  @ApiProperty({ type: 'integer' })
  count!: number;
}

export class MemberFinancialSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: String })
  display_name!: string;

  @ApiProperty({ type: 'integer' })
  fronted_minor!: number;

  @ApiProperty({ type: 'integer' })
  allocated_minor!: number;

  @ApiProperty({ type: 'integer' })
  current_net_minor!: number;
}

export class TopExpenseItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String })
  description!: string;

  @ApiProperty({ type: String })
  category!: string;

  @ApiProperty({ type: 'integer' })
  amount_minor!: number;

  @ApiProperty({ type: String, format: 'uuid' })
  payer_member_id!: string;

  @ApiProperty({ type: String })
  payer_display_name!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurred_at!: string;
}

export class ResponsibilityMixItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  member_id!: string;

  @ApiProperty({ type: String })
  display_name!: string;

  @ApiProperty({ type: 'integer' })
  completed_count!: number;

  @ApiProperty({ type: 'integer' })
  completed_points!: number;

  @ApiProperty({ type: 'integer' })
  on_time_count!: number;

  @ApiProperty({ type: 'integer' })
  late_count!: number;

  @ApiProperty({ type: 'integer' })
  coverage_count!: number;
}

export class CompletionStatusItemDto {
  @ApiProperty({ type: String, enum: ['ON_TIME', 'LATE', 'SKIPPED', 'OVERDUE_CURRENT'] })
  status!: 'ON_TIME' | 'LATE' | 'SKIPPED' | 'OVERDUE_CURRENT';

  @ApiProperty({ type: 'integer' })
  count!: number;
}

export class SwapTrendPointDto {
  @ApiProperty({ type: String })
  bucket_key!: string;

  @ApiProperty({ type: String })
  label!: string;

  @ApiProperty({ type: 'integer' })
  request_count!: number;

  @ApiProperty({ type: 'integer' })
  accepted_count!: number;

  @ApiProperty({ type: 'integer' })
  declined_count!: number;

  @ApiProperty({ type: Number, nullable: true })
  acceptance_rate!: number | null;
}

export class HeatmapDayDto {
  @ApiProperty({ type: String, format: 'date' })
  local_date!: string;

  @ApiProperty({ type: 'integer' })
  total_count!: number;

  @ApiProperty({ type: 'integer' })
  completed_count!: number;

  @ApiProperty({ type: 'integer' })
  overdue_count!: number;
}

export class BalanceScoreDto {
  @ApiProperty({ type: String, enum: ['computed', 'insufficient_data'] })
  status!: 'computed' | 'insufficient_data';

  @ApiProperty({ type: 'integer', nullable: true })
  score!: number | null;

  @ApiProperty({ type: 'integer' })
  completed_count!: number;

  @ApiProperty({ type: 'integer' })
  member_count!: number;
}

export class DeterministicInsightDto {
  @ApiProperty({ type: String })
  code!: string;

  @ApiProperty({ type: String, enum: ['info', 'attention', 'positive'] })
  severity!: 'info' | 'attention' | 'positive';

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  summary!: string;

  @ApiProperty({ type: Object })
  facts!: Record<string, unknown>;
}

export class AnalyticsOverviewDto {
  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiProperty({ type: String, format: 'date' })
  prior_from!: string;

  @ApiProperty({ type: String, format: 'date' })
  prior_to!: string;

  @ApiProperty({ type: String })
  timezone!: string;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, enum: ['day', 'week', 'month'] })
  bucket!: 'day' | 'week' | 'month';

  @ApiProperty({ type: String, format: 'date-time' })
  as_of!: string;

  @ApiProperty({ type: () => AnalyticsKpisDto })
  kpis!: AnalyticsKpisDto;

  @ApiProperty({ type: () => [ExpenseTrendPointDto] })
  expense_trend!: ExpenseTrendPointDto[];

  @ApiProperty({ type: () => [ExpenseCategoryBreakdownDto] })
  expense_categories!: ExpenseCategoryBreakdownDto[];

  @ApiProperty({ type: () => [MemberFinancialSummaryDto] })
  member_financials!: MemberFinancialSummaryDto[];

  @ApiProperty({ type: () => [ResponsibilityMixItemDto] })
  responsibility_mix!: ResponsibilityMixItemDto[];

  @ApiProperty({ type: () => [CompletionStatusItemDto] })
  completion_status!: CompletionStatusItemDto[];

  @ApiProperty({ type: () => [SwapTrendPointDto] })
  swap_trend!: SwapTrendPointDto[];

  @ApiProperty({ type: () => BalanceScoreDto })
  balance_score!: BalanceScoreDto;

  @ApiProperty({ type: () => [DeterministicInsightDto] })
  insights!: DeterministicInsightDto[];
}

export class ExpenseAnalyticsDto {
  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiProperty({ type: String, format: 'date' })
  prior_from!: string;

  @ApiProperty({ type: String, format: 'date' })
  prior_to!: string;

  @ApiProperty({ type: String })
  timezone!: string;

  @ApiProperty({ type: String, minLength: 3, maxLength: 3 })
  currency!: string;

  @ApiProperty({ type: String, enum: ['day', 'week', 'month'] })
  bucket!: 'day' | 'week' | 'month';

  @ApiProperty({ type: String, format: 'date-time' })
  as_of!: string;

  @ApiProperty({ type: 'integer' })
  total_spend_minor!: number;

  @ApiProperty({ type: 'integer' })
  prior_total_spend_minor!: number;

  @ApiProperty({ type: 'integer' })
  spend_delta_minor!: number;

  @ApiProperty({ type: Number, nullable: true })
  spend_delta_pct!: number | null;

  @ApiProperty({ type: () => [ExpenseTrendPointDto] })
  expense_trend!: ExpenseTrendPointDto[];

  @ApiProperty({ type: () => [ExpenseCategoryBreakdownDto] })
  expense_categories!: ExpenseCategoryBreakdownDto[];

  @ApiProperty({ type: () => [MemberFinancialSummaryDto] })
  member_financials!: MemberFinancialSummaryDto[];

  @ApiProperty({ type: () => [TopExpenseItemDto] })
  top_expenses!: TopExpenseItemDto[];

  @ApiProperty({ type: () => [DeterministicInsightDto] })
  insights!: DeterministicInsightDto[];
}

export class ResponsibilityAnalyticsDto {
  @ApiProperty({ type: String, format: 'date' })
  from!: string;

  @ApiProperty({ type: String, format: 'date' })
  to!: string;

  @ApiProperty({ type: String })
  timezone!: string;

  @ApiProperty({ type: String, enum: ['day', 'week', 'month'] })
  bucket!: 'day' | 'week' | 'month';

  @ApiProperty({ type: String, format: 'date-time' })
  as_of!: string;

  @ApiProperty({ type: () => [ResponsibilityMixItemDto] })
  responsibility_mix!: ResponsibilityMixItemDto[];

  @ApiProperty({ type: () => [CompletionStatusItemDto] })
  completion_status!: CompletionStatusItemDto[];

  @ApiProperty({ type: () => [SwapTrendPointDto] })
  swap_trend!: SwapTrendPointDto[];

  @ApiProperty({ type: () => [HeatmapDayDto] })
  heatmap!: HeatmapDayDto[];

  @ApiProperty({ type: () => BalanceScoreDto })
  balance_score!: BalanceScoreDto;

  @ApiProperty({ type: () => [DeterministicInsightDto] })
  insights!: DeterministicInsightDto[];
}
