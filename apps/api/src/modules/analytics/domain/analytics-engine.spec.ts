import { describe, expect, it } from 'vitest';
import {
  computeWorkloadBalanceScore,
  generateDeterministicInsights,
  resolveBucketGranularity,
} from './analytics-engine';

describe('Analytics deterministic engine', () => {
  it('AC-AN-004 returns insufficient_data when members < 2 or completions < 10', () => {
    expect(computeWorkloadBalanceScore([12], 12).status).toBe('insufficient_data');
    expect(computeWorkloadBalanceScore([5, 4], 9)).toEqual({
      status: 'insufficient_data',
      score: null,
      completed_count: 9,
      member_count: 2,
    });
  });

  it('computes 100 for perfect equality and 0 for total concentration', () => {
    expect(computeWorkloadBalanceScore([10, 10, 10], 30)).toMatchObject({
      status: 'computed',
      score: 100,
    });
    expect(computeWorkloadBalanceScore([15, 0, 0], 15)).toMatchObject({
      status: 'computed',
      score: 0,
    });
  });

  it('AC-AN-005 emits identical deterministic insight codes and facts on repeated runs', () => {
    const input = {
      asOf: '2026-08-08T12:00:00.000Z',
      currency: 'USD',
      currentTotalSpendMinor: 24000,
      priorTotalSpendMinor: 15000,
      categories: [
        { category: 'GROCERIES', amount_minor: 14000, share: 14000 / 24000 },
        { category: 'UTILITIES', amount_minor: 10000, share: 10000 / 24000 },
      ],
      memberWork: [
        { member_id: 'a', display_name: 'Maya', completed_points: 10 },
        { member_id: 'b', display_name: 'Jordan', completed_points: 4 },
      ],
      totalCompletedOccurrences: 14,
      lateCompletedCount: 3,
      currentOverdueCount: 1,
      relevantOccurrencesCount: 15,
      taskSwapRates: [
        { task_id: 't1', task_title: 'Dinner', request_count: 3, occurrence_count: 6 },
      ],
      allMemberNetsZero: true,
      hasMembers: true,
    };

    const run1 = generateDeterministicInsights(input);
    const run2 = generateDeterministicInsights(input);
    expect(run1).toEqual(run2);
    expect(run1.map((i) => i.code)).toEqual([
      'EXPENSE_PERIOD_UP',
      'CATEGORY_DOMINANT',
      'TASK_SWAP_FRICTION',
      'WORKLOAD_IMBALANCE',
      'COMPLETION_CONCERN',
      'ALL_SETTLED',
    ]);
  });

  it('selects day/week/month bucket granularity per spec', () => {
    expect(resolveBucketGranularity('2026-08-01', '2026-08-31')).toBe('day');
    expect(resolveBucketGranularity('2026-06-01', '2026-08-31')).toBe('week');
    expect(resolveBucketGranularity('2026-01-01', '2026-08-31')).toBe('month');
  });
});
