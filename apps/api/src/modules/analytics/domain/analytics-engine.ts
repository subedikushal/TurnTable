import {
  addDaysToLocalDate,
  daysBetweenLocalDates,
  parseLocalDate,
  weekdayOfLocalDate,
} from '../../responsibilities/domain/recurrence';

export type BucketGranularity = 'day' | 'week' | 'month';

export interface BalanceScoreResult {
  status: 'computed' | 'insufficient_data';
  score: number | null;
  completed_count: number;
  member_count: number;
}

export interface DeterministicInsight {
  code:
    | 'EXPENSE_PERIOD_UP'
    | 'CATEGORY_DOMINANT'
    | 'TASK_SWAP_FRICTION'
    | 'WORKLOAD_IMBALANCE'
    | 'COMPLETION_CONCERN'
    | 'ALL_SETTLED';
  severity: 'info' | 'attention' | 'positive';
  title: string;
  summary: string;
  facts: Record<string, unknown>;
}

export function resolveBucketGranularity(
  fromDate: string,
  toDate: string,
  requested?: string,
): BucketGranularity {
  if (requested === 'day' || requested === 'week' || requested === 'month') {
    return requested;
  }
  const spanDays = daysBetweenLocalDates(fromDate, toDate) + 1;
  if (spanDays <= 31) return 'day';
  if (spanDays <= 120) return 'week';
  return 'month';
}

export function bucketKeyForLocalDate(localDate: string, granularity: BucketGranularity): string {
  if (granularity === 'day') return localDate;
  if (granularity === 'month') return localDate.slice(0, 7);
  // Week bucket anchored to Monday
  const dow = weekdayOfLocalDate(localDate); // 0=SU..6=SA
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysToLocalDate(localDate, offsetToMonday);
}

export function buildBucketsInRange(
  fromDate: string,
  toDate: string,
  granularity: BucketGranularity,
): { bucketKey: string; label: string }[] {
  const seen = new Set<string>();
  const buckets: { bucketKey: string; label: string }[] = [];
  let cursor = fromDate;
  while (cursor <= toDate) {
    const key = bucketKeyForLocalDate(cursor, granularity);
    if (!seen.has(key)) {
      seen.add(key);
      buckets.push({ bucketKey: key, label: formatBucketLabel(key, granularity) });
    }
    cursor = addDaysToLocalDate(cursor, 1);
  }
  return buckets;
}

function formatBucketLabel(key: string, granularity: BucketGranularity): string {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (granularity === 'month') {
    const [y, m] = key.split('-');
    return `${months[Number(m) - 1] ?? m} ${y ?? ''}`.trim();
  }
  const { month, day } = parseLocalDate(key);
  const base = `${months[month - 1] ?? String(month)} ${day}`;
  return granularity === 'week' ? `Wk ${base}` : base;
}

export function computeWorkloadBalanceScore(
  memberCompletedPoints: readonly number[],
  totalCompletedCount: number,
): BalanceScoreResult {
  const n = memberCompletedPoints.length;
  if (n < 2 || totalCompletedCount < 10) {
    return {
      status: 'insufficient_data',
      score: null,
      completed_count: totalCompletedCount,
      member_count: n,
    };
  }
  const sum = memberCompletedPoints.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) {
    return {
      status: 'insufficient_data',
      score: null,
      completed_count: totalCompletedCount,
      member_count: n,
    };
  }

  let absDiffSum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      absDiffSum += Math.abs((memberCompletedPoints[i] ?? 0) - (memberCompletedPoints[j] ?? 0));
    }
  }
  const gini = absDiffSum / (2 * n * sum);
  const maxGini = (n - 1) / n;
  const normalizedGini = maxGini > 0 ? Math.min(1, Math.max(0, gini / maxGini)) : 0;
  const score = Math.round(100 * (1 - normalizedGini));

  return {
    status: 'computed',
    score,
    completed_count: totalCompletedCount,
    member_count: n,
  };
}

export function generateDeterministicInsights(input: {
  asOf: string;
  currency: string;
  currentTotalSpendMinor: number;
  priorTotalSpendMinor: number;
  categories: readonly { category: string; amount_minor: number; share: number }[];
  memberWork: readonly {
    member_id: string;
    display_name: string;
    completed_points: number;
  }[];
  totalCompletedOccurrences: number;
  lateCompletedCount: number;
  currentOverdueCount: number;
  relevantOccurrencesCount: number;
  taskSwapRates: readonly {
    task_id: string;
    task_title: string;
    request_count: number;
    occurrence_count: number;
  }[];
  allMemberNetsZero: boolean;
  hasMembers: boolean;
}): DeterministicInsight[] {
  const insights: DeterministicInsight[] = [];

  // 1. EXPENSE_PERIOD_UP: current >= prior * 1.20 and absolute increase >= 1000 minor units
  if (
    input.priorTotalSpendMinor > 0 &&
    input.currentTotalSpendMinor >= Math.ceil(input.priorTotalSpendMinor * 1.2) &&
    input.currentTotalSpendMinor - input.priorTotalSpendMinor >= 1000
  ) {
    const pctChange = Math.round(
      ((input.currentTotalSpendMinor - input.priorTotalSpendMinor) / input.priorTotalSpendMinor) *
        100,
    );
    const topDriver = input.categories[0]?.category ?? 'OTHER';
    insights.push({
      code: 'EXPENSE_PERIOD_UP',
      severity: 'attention',
      title: 'Shared spending rose this period',
      summary: `Shared spending is up ${pctChange}% vs previous period, mainly ${topDriver.replaceAll('_', ' ').toLowerCase()}.`,
      facts: {
        current: input.currentTotalSpendMinor,
        prior: input.priorTotalSpendMinor,
        pct_change: pctChange,
        top_driver: topDriver,
        currency: input.currency,
      },
    });
  }

  // 2. CATEGORY_DOMINANT: one category >= 40% of total and total > 0
  const topCategory = input.categories[0];
  if (topCategory && input.currentTotalSpendMinor > 0 && topCategory.share >= 0.4) {
    const pct = Math.round(topCategory.share * 100);
    const prettyCategory =
      topCategory.category.charAt(0).toUpperCase() +
      topCategory.category.slice(1).toLowerCase().replaceAll('_', ' ');
    insights.push({
      code: 'CATEGORY_DOMINANT',
      severity: 'info',
      title: 'Top spending category',
      summary: `${prettyCategory} accounts for ${pct}% of shared spending.`,
      facts: {
        category: topCategory.category,
        share: Number(topCategory.share.toFixed(4)),
        amount: topCategory.amount_minor,
        currency: input.currency,
      },
    });
  }

  // 3. TASK_SWAP_FRICTION: rate >= 30% with >= 5 eligible occurrences
  const frictionTask = [...input.taskSwapRates]
    .filter((t) => t.occurrence_count >= 5 && t.request_count / t.occurrence_count >= 0.3)
    .sort((a, b) => b.request_count / b.occurrence_count - a.request_count / a.occurrence_count)[0];
  if (frictionTask) {
    const rate = frictionTask.request_count / frictionTask.occurrence_count;
    insights.push({
      code: 'TASK_SWAP_FRICTION',
      severity: 'attention',
      title: 'Frequent swap requests on a routine',
      summary: `${frictionTask.task_title} is frequently swapped (${Math.round(rate * 100)}%); consider adjusting its schedule.`,
      facts: {
        task_id: frictionTask.task_id,
        task_title: frictionTask.task_title,
        rate: Number(rate.toFixed(4)),
        requests: frictionTask.request_count,
        occurrences: frictionTask.occurrence_count,
      },
    });
  }

  // 4. WORKLOAD_IMBALANCE: one member points >= mean * 1.25; >= 10 completions; >= 2 members
  if (input.memberWork.length >= 2 && input.totalCompletedOccurrences >= 10) {
    const totalPoints = input.memberWork.reduce((acc, m) => acc + m.completed_points, 0);
    const mean = totalPoints / input.memberWork.length;
    const highest = [...input.memberWork].sort((a, b) => {
      if (b.completed_points !== a.completed_points) return b.completed_points - a.completed_points;
      return a.member_id.localeCompare(b.member_id);
    })[0];
    if (highest && mean > 0 && highest.completed_points >= mean * 1.25) {
      insights.push({
        code: 'WORKLOAD_IMBALANCE',
        severity: 'info',
        title: 'Uneven task completions this period',
        summary: `${highest.display_name} completed more responsibilities than the household average this period.`,
        facts: {
          member_id: highest.member_id,
          display_name: highest.display_name,
          member_points: highest.completed_points,
          mean: Number(mean.toFixed(2)),
          sample: input.totalCompletedOccurrences,
        },
      });
    }
  }

  // 5. COMPLETION_CONCERN: (late + currentOverdue) / relevant >= 20% with >= 10 occurrences
  if (input.relevantOccurrencesCount >= 10) {
    const rate =
      (input.lateCompletedCount + input.currentOverdueCount) / input.relevantOccurrencesCount;
    if (rate >= 0.2) {
      insights.push({
        code: 'COMPLETION_CONCERN',
        severity: 'attention',
        title: 'Late or overdue responsibilities',
        summary: `${Math.round(rate * 100)}% of tasks finished late or remain overdue.`,
        facts: {
          late: input.lateCompletedCount,
          overdue: input.currentOverdueCount,
          relevant: input.relevantOccurrencesCount,
          rate: Number(rate.toFixed(4)),
        },
      });
    }
  }

  // 6. ALL_SETTLED
  if (input.hasMembers && input.allMemberNetsZero) {
    insights.push({
      code: 'ALL_SETTLED',
      severity: 'positive',
      title: 'All balances settled',
      summary: 'Everyone in the household is completely settled up.',
      facts: {
        as_of: input.asOf,
      },
    });
  }

  return insights;
}
