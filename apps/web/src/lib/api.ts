import type { components } from '@turntable/api-client';

export type Schemas = components['schemas'];

export type UserDto = Schemas['UserDto'];
export type MeResponseDto = Schemas['MeResponseDto'];
export type HouseholdDto = Schemas['HouseholdDto'];
export type HouseholdListItemDto = Schemas['HouseholdListItemDto'];
export type MemberDto = Schemas['MemberDto'];
export type InvitationDto = Schemas['InvitationDto'];
export type TaskDto = Schemas['TaskDto'];
export type TaskOccurrenceDto = Schemas['TaskOccurrenceDto'];
export type AwayPeriodDto = Schemas['AwayPeriodDto'];
export type SwapRequestDto = Schemas['SwapRequestDto'];
export type SwapRequestListResponseDto = Schemas['SwapRequestListResponseDto'];
export type ExpenseDto = Schemas['ExpenseDto'];
export type ExpenseListResponseDto = Schemas['ExpenseListResponseDto'];
export type BalancesResponseDto = Schemas['BalancesResponseDto'];
export type SettlementSuggestionsResponseDto = Schemas['SettlementSuggestionsResponseDto'];
export type SettlementDto = Schemas['SettlementDto'];
export type SettlementListResponseDto = Schemas['SettlementListResponseDto'];
export type AnalyticsOverviewDto = Schemas['AnalyticsOverviewDto'];
export type ExpenseAnalyticsDto = Schemas['ExpenseAnalyticsDto'];
export type ResponsibilityAnalyticsDto = Schemas['ResponsibilityAnalyticsDto'];
export type ExpenseCategoryBreakdownDto = Schemas['ExpenseCategoryBreakdownDto'];
export type ExpenseTrendPointDto = Schemas['ExpenseTrendPointDto'];
export type HeatmapDayDto = Schemas['HeatmapDayDto'];
export type MemberFinancialSummaryDto = Schemas['MemberFinancialSummaryDto'];
export type ResponsibilityMixItemDto = Schemas['ResponsibilityMixItemDto'];
export type ActivityEventDto = Schemas['ActivityEventDto'];
export type ActivityListResponseDto = Schemas['ActivityListResponseDto'];
export type NotificationPreferencesDto = Schemas['NotificationPreferencesDto'];
export type ProblemDetailsDto = Schemas['ProblemDetailsDto'];

export class ApiProblemError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId?: string;
  readonly errors?: Array<{ field?: string; reason: string }>;

  constructor(problem: Partial<ProblemDetailsDto> & { status: number }) {
    super(problem.detail ?? problem.title ?? 'Request failed');
    this.name = 'ApiProblemError';
    this.status = problem.status;
    this.code = problem.code ?? 'UNKNOWN_ERROR';
    if (problem.trace_id) this.traceId = problem.trace_id;
    if (problem.errors) this.errors = problem.errors;
  }
}

export function createIdempotencyKey(prefix = 'tt'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function apiFetch<T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    idempotent?: boolean;
    idempotencyKey?: string;
  },
): Promise<T> {
  const method = options?.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options?.idempotent) {
    headers['Idempotency-Key'] = options.idempotencyKey ?? createIdempotencyKey();
  }

  const response = await fetch(`/api/v1${path}`, {
    method,
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    cache: 'no-store',
  });

  if (!response.ok) {
    let parsed: Partial<ProblemDetailsDto> = {};
    try {
      parsed = (await response.json()) as Partial<ProblemDetailsDto>;
    } catch {
      // non-json fallback
    }
    throw new ApiProblemError({ ...parsed, status: response.status });
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
