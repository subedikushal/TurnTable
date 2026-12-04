import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { HouseholdAuthorizationService } from '../../households/application/household-authorization.service';
import {
  addDaysToLocalDate,
  dateOnlyToLocalDateString,
  daysBetweenLocalDates,
  formatDateInTimeZone,
  localDateStringToDateOnly,
  parseLocalDate,
  resolveLocalDateTimeToUtc,
} from '../../responsibilities/domain/recurrence';
import { SettlementsService } from '../../settlements/application/settlements.service';
import type {
  AnalyticsOverviewDto,
  CompletionStatusItemDto,
  ExpenseAnalyticsDto,
  ExpenseCategoryBreakdownDto,
  ExpenseTrendPointDto,
  HeatmapDayDto,
  MemberFinancialSummaryDto,
  ResponsibilityAnalyticsDto,
  ResponsibilityMixItemDto,
  SwapTrendPointDto,
  TopExpenseItemDto,
} from '../api/analytics.dto';
import {
  bucketKeyForLocalDate,
  buildBucketsInRange,
  computeWorkloadBalanceScore,
  generateDeterministicInsights,
  resolveBucketGranularity,
} from '../domain/analytics-engine';

interface AnalyticsDateRange {
  from: string;
  to: string;
  priorFrom: string;
  priorTo: string;
  bucket: 'day' | 'week' | 'month';
}

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(HouseholdAuthorizationService)
    private readonly authorization: HouseholdAuthorizationService,
    @Inject(SettlementsService) private readonly settlements: SettlementsService,
  ) {}

  async getOverview(
    actorUserId: string,
    householdId: string,
    query: { from?: string; to?: string; bucket?: string },
  ): Promise<AnalyticsOverviewDto> {
    const data = await this.computeFullAnalytics(actorUserId, householdId, query);
    return {
      from: data.range.from,
      to: data.range.to,
      prior_from: data.range.priorFrom,
      prior_to: data.range.priorTo,
      timezone: data.timezone,
      currency: data.currency,
      bucket: data.range.bucket,
      as_of: data.asOf.toISOString(),
      kpis: data.kpis,
      expense_trend: data.expenseTrend,
      expense_categories: data.expenseCategories,
      member_financials: data.memberFinancials,
      responsibility_mix: data.responsibilityMix,
      completion_status: data.completionStatus,
      swap_trend: data.swapTrend,
      balance_score: data.balanceScore,
      insights: data.insights,
    };
  }

  async getExpenseAnalytics(
    actorUserId: string,
    householdId: string,
    query: { from?: string; to?: string; bucket?: string },
  ): Promise<ExpenseAnalyticsDto> {
    const data = await this.computeFullAnalytics(actorUserId, householdId, query);
    return {
      from: data.range.from,
      to: data.range.to,
      prior_from: data.range.priorFrom,
      prior_to: data.range.priorTo,
      timezone: data.timezone,
      currency: data.currency,
      bucket: data.range.bucket,
      as_of: data.asOf.toISOString(),
      total_spend_minor: data.kpis.household_spend_minor,
      prior_total_spend_minor: data.kpis.prior_household_spend_minor,
      spend_delta_minor: data.kpis.spend_delta_minor,
      spend_delta_pct: data.kpis.spend_delta_pct,
      expense_trend: data.expenseTrend,
      expense_categories: data.expenseCategories,
      member_financials: data.memberFinancials,
      top_expenses: data.topExpenses,
      insights: data.insights.filter((i) =>
        ['EXPENSE_PERIOD_UP', 'CATEGORY_DOMINANT', 'ALL_SETTLED'].includes(i.code),
      ),
    };
  }

  async getResponsibilityAnalytics(
    actorUserId: string,
    householdId: string,
    query: { from?: string; to?: string; bucket?: string; task_id?: string },
  ): Promise<ResponsibilityAnalyticsDto> {
    const data = await this.computeFullAnalytics(actorUserId, householdId, query);
    return {
      from: data.range.from,
      to: data.range.to,
      timezone: data.timezone,
      bucket: data.range.bucket,
      as_of: data.asOf.toISOString(),
      responsibility_mix: data.responsibilityMix,
      completion_status: data.completionStatus,
      swap_trend: data.swapTrend,
      heatmap: data.heatmap,
      balance_score: data.balanceScore,
      insights: data.insights.filter((i) =>
        ['TASK_SWAP_FRICTION', 'WORKLOAD_IMBALANCE', 'COMPLETION_CONCERN'].includes(i.code),
      ),
    };
  }

  private resolveDateRange(
    timezone: string,
    now: Date,
    query: { from?: string; to?: string; bucket?: string },
  ): AnalyticsDateRange {
    const todayLocal = formatDateInTimeZone(now, timezone);
    const defaultFrom = `${todayLocal.slice(0, 7)}-01`;
    const from = query.from ? (parseLocalDate(query.from), query.from) : defaultFrom;
    const to = query.to ? (parseLocalDate(query.to), query.to) : todayLocal;
    if (from > to) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'from date must not be after to date',
        errors: [{ field: 'from', reason: 'invalid_date_range' }],
      });
    }
    if (query.bucket && !['auto', 'day', 'week', 'month'].includes(query.bucket)) {
      throw new UnprocessableEntityException({
        code: 'VALIDATION_ERROR',
        message: 'bucket must be auto, day, week, or month',
        errors: [{ field: 'bucket', reason: 'invalid_bucket' }],
      });
    }
    const spanDays = daysBetweenLocalDates(from, to) + 1;
    const priorTo = addDaysToLocalDate(from, -1);
    const priorFrom = addDaysToLocalDate(priorTo, -(spanDays - 1));
    const bucket = resolveBucketGranularity(from, to, query.bucket);
    return { from, to, priorFrom, priorTo, bucket };
  }

  private async computeFullAnalytics(
    actorUserId: string,
    householdId: string,
    query: { from?: string; to?: string; bucket?: string; task_id?: string },
  ) {
    const actor = await this.authorization.requireActiveMembership(actorUserId, householdId);
    const asOf = new Date();
    const household = await this.prisma.household.findUniqueOrThrow({ where: { id: householdId } });
    const range = this.resolveDateRange(household.timezone, asOf, query);

    const priorStartInstant = resolveLocalDateTimeToUtc(
      range.priorFrom,
      'TIME',
      '00:00:00',
      household.timezone,
    );
    const endInstant = resolveLocalDateTimeToUtc(range.to, 'ALL_DAY', null, household.timezone);

    const [memberships, balanceState, expenses, occurrences, swapRequests] = await Promise.all([
      this.prisma.householdMembership.findMany({
        where: { householdId },
        include: { user: { select: { displayName: true } } },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      }),
      this.settlements.loadHouseholdBalanceState(this.prisma, householdId),
      this.prisma.expense.findMany({
        where: {
          householdId,
          status: 'ACTIVE',
          occurredAt: { gte: priorStartInstant, lte: endInstant },
        },
        include: { splits: true },
        orderBy: [{ amountMinor: 'desc' }, { occurredAt: 'desc' }],
      }),
      this.prisma.taskOccurrence.findMany({
        where: {
          householdId,
          ...(query.task_id ? { taskId: query.task_id } : {}),
          localDate: {
            gte: localDateStringToDateOnly(range.from),
            lte: localDateStringToDateOnly(range.to),
          },
        },
        include: { task: { select: { title: true, weight: true } } },
      }),
      this.prisma.swapRequest.findMany({
        where: {
          householdId,
          createdAt: {
            gte: resolveLocalDateTimeToUtc(range.from, 'TIME', '00:00:00', household.timezone),
            lte: endInstant,
          },
          ...(query.task_id ? { sourceOccurrence: { taskId: query.task_id } } : {}),
        },
        include: { sourceOccurrence: { select: { taskId: true } } },
      }),
    ]);

    const memberNames = new Map(memberships.map((m) => [m.id, m.user.displayName]));
    const activeMemberIds = memberships.filter((m) => m.status === 'ACTIVE').map((m) => m.id);
    const currentNetMap = new Map(balanceState.nets.map((n) => [n.memberId, Number(n.netMinor)]));

    // Partition expenses by household local date into current vs prior span
    const currentExpenses = [];
    let priorTotalSpend = 0;
    for (const exp of expenses) {
      const localDay = formatDateInTimeZone(exp.occurredAt, household.timezone);
      if (localDay >= range.from && localDay <= range.to) {
        currentExpenses.push({ ...exp, localDay });
      } else if (localDay >= range.priorFrom && localDay <= range.priorTo) {
        priorTotalSpend += Number(exp.amountMinor);
      }
    }

    const totalSpend = currentExpenses.reduce((acc, e) => acc + Number(e.amountMinor), 0);
    const spendDelta = totalSpend - priorTotalSpend;
    const spendDeltaPct =
      priorTotalSpend > 0 ? Number(((spendDelta / priorTotalSpend) * 100).toFixed(1)) : null;

    // Expense trend buckets
    const buckets = buildBucketsInRange(range.from, range.to, range.bucket);
    const trendAccum = new Map<string, { amount: number; count: number }>(
      buckets.map((b) => [b.bucketKey, { amount: 0, count: 0 }]),
    );
    const categoryAccum = new Map<string, { amount: number; count: number }>();
    const frontedAccum = new Map<string, number>();
    const allocatedAccum = new Map<string, number>();

    for (const exp of currentExpenses) {
      const amt = Number(exp.amountMinor);
      const bKey = bucketKeyForLocalDate(exp.localDay, range.bucket);
      const tb = trendAccum.get(bKey);
      if (tb) {
        tb.amount += amt;
        tb.count += 1;
      }

      const cat = categoryAccum.get(exp.category) ?? { amount: 0, count: 0 };
      cat.amount += amt;
      cat.count += 1;
      categoryAccum.set(exp.category, cat);

      frontedAccum.set(exp.payerMemberId, (frontedAccum.get(exp.payerMemberId) ?? 0) + amt);
      for (const split of exp.splits) {
        allocatedAccum.set(
          split.memberId,
          (allocatedAccum.get(split.memberId) ?? 0) + Number(split.amountMinor),
        );
      }
    }

    const expenseTrend: ExpenseTrendPointDto[] = buckets.map((b) => {
      const val = trendAccum.get(b.bucketKey) ?? { amount: 0, count: 0 };
      return {
        bucket_key: b.bucketKey,
        label: b.label,
        amount_minor: val.amount,
        count: val.count,
      };
    });

    const expenseCategories: ExpenseCategoryBreakdownDto[] = [...categoryAccum.entries()]
      .sort((a, b) => b[1].amount - a[1].amount || a[0].localeCompare(b[0]))
      .map(([category, v]) => ({
        category,
        amount_minor: v.amount,
        share: totalSpend > 0 ? Number((v.amount / totalSpend).toFixed(4)) : 0,
        count: v.count,
      }));

    const financialMemberIds = [
      ...new Set([...activeMemberIds, ...frontedAccum.keys(), ...allocatedAccum.keys()]),
    ];
    const memberFinancials: MemberFinancialSummaryDto[] = financialMemberIds.map((id) => ({
      member_id: id,
      display_name: memberNames.get(id) ?? 'Former Member',
      fronted_minor: frontedAccum.get(id) ?? 0,
      allocated_minor: allocatedAccum.get(id) ?? 0,
      current_net_minor: currentNetMap.get(id) ?? 0,
    }));

    const topExpenses: TopExpenseItemDto[] = currentExpenses.slice(0, 5).map((e) => ({
      id: e.id,
      description: e.description,
      category: e.category,
      amount_minor: Number(e.amountMinor),
      payer_member_id: e.payerMemberId,
      payer_display_name: memberNames.get(e.payerMemberId) ?? 'Former Member',
      occurred_at: e.occurredAt.toISOString(),
    }));

    // Responsibilities metrics (completed credited to completedByMemberId)
    const workByMember = new Map<
      string,
      { completed: number; points: number; onTime: number; late: number; coverage: number }
    >(
      activeMemberIds.map((id) => [
        id,
        { completed: 0, points: 0, onTime: 0, late: 0, coverage: 0 },
      ]),
    );

    let onTimeCount = 0;
    let lateCount = 0;
    let skippedCount = 0;
    let overdueCurrentCount = 0;

    const heatmapMap = new Map<string, { total: number; completed: number; overdue: number }>();
    const taskOccurrenceCounts = new Map<string, { title: string; count: number }>();

    for (const occ of occurrences) {
      if (occ.status === 'CANCELED') continue;
      const localDay = dateOnlyToLocalDateString(occ.localDate);
      const hm = heatmapMap.get(localDay) ?? { total: 0, completed: 0, overdue: 0 };
      hm.total += 1;

      const tc = taskOccurrenceCounts.get(occ.taskId) ?? { title: occ.task.title, count: 0 };
      tc.count += 1;
      taskOccurrenceCounts.set(occ.taskId, tc);

      if (occ.status === 'COMPLETED' && occ.completedByMemberId && occ.completedAt) {
        const isOnTime = occ.completedAt.getTime() <= occ.dueAt.getTime();
        if (isOnTime) onTimeCount += 1;
        else lateCount += 1;
        hm.completed += 1;

        const entry = workByMember.get(occ.completedByMemberId) ?? {
          completed: 0,
          points: 0,
          onTime: 0,
          late: 0,
          coverage: 0,
        };
        entry.completed += 1;
        entry.points += occ.task.weight;
        if (isOnTime) entry.onTime += 1;
        else entry.late += 1;
        if (
          occ.nominalAssigneeMemberId &&
          occ.nominalAssigneeMemberId !== occ.completedByMemberId
        ) {
          entry.coverage += 1;
        }
        workByMember.set(occ.completedByMemberId, entry);
      } else if (occ.status === 'SKIPPED') {
        skippedCount += 1;
      } else if (occ.status === 'SCHEDULED' && occ.dueAt.getTime() < asOf.getTime()) {
        overdueCurrentCount += 1;
        hm.overdue += 1;
      }

      heatmapMap.set(localDay, hm);
    }

    const totalCompleted = onTimeCount + lateCount;
    const responsibilityMix: ResponsibilityMixItemDto[] = [...workByMember.entries()].map(
      ([memberId, stats]) => ({
        member_id: memberId,
        display_name: memberNames.get(memberId) ?? 'Former Member',
        completed_count: stats.completed,
        completed_points: stats.points,
        on_time_count: stats.onTime,
        late_count: stats.late,
        coverage_count: stats.coverage,
      }),
    );

    const completionStatus: CompletionStatusItemDto[] = [
      { status: 'ON_TIME', count: onTimeCount },
      { status: 'LATE', count: lateCount },
      { status: 'SKIPPED', count: skippedCount },
      { status: 'OVERDUE_CURRENT', count: overdueCurrentCount },
    ];

    const heatmap: HeatmapDayDto[] = [...heatmapMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([localDate, v]) => ({
        local_date: localDate,
        total_count: v.total,
        completed_count: v.completed,
        overdue_count: v.overdue,
      }));

    // Swap trend & per-task swap rates
    const swapAccum = new Map<string, { req: number; acc: number; dec: number }>(
      buckets.map((b) => [b.bucketKey, { req: 0, acc: 0, dec: 0 }]),
    );
    const taskSwapCounts = new Map<string, number>();

    for (const sr of swapRequests) {
      const localDay = formatDateInTimeZone(sr.createdAt, household.timezone);
      const bKey = bucketKeyForLocalDate(localDay, range.bucket);
      const bucketStat = swapAccum.get(bKey);
      if (bucketStat) {
        bucketStat.req += 1;
        if (sr.status === 'ACCEPTED') bucketStat.acc += 1;
        if (sr.status === 'DECLINED') bucketStat.dec += 1;
      }
      const taskId = sr.sourceOccurrence.taskId;
      taskSwapCounts.set(taskId, (taskSwapCounts.get(taskId) ?? 0) + 1);
    }

    const swapTrend: SwapTrendPointDto[] = buckets.map((b) => {
      const v = swapAccum.get(b.bucketKey) ?? { req: 0, acc: 0, dec: 0 };
      const decided = v.acc + v.dec;
      return {
        bucket_key: b.bucketKey,
        label: b.label,
        request_count: v.req,
        accepted_count: v.acc,
        declined_count: v.dec,
        acceptance_rate: decided > 0 ? Number((v.acc / decided).toFixed(4)) : null,
      };
    });

    const activeMemberPoints = activeMemberIds.map((id) => workByMember.get(id)?.points ?? 0);
    const balanceScore = computeWorkloadBalanceScore(activeMemberPoints, totalCompleted);

    const taskSwapRates = [...taskOccurrenceCounts.entries()].map(([taskId, meta]) => ({
      task_id: taskId,
      task_title: meta.title,
      request_count: taskSwapCounts.get(taskId) ?? 0,
      occurrence_count: meta.count,
    }));

    const relevantOccurrencesCount = onTimeCount + lateCount + skippedCount + overdueCurrentCount;
    const allMemberNetsZero = balanceState.nets.every((n) => n.netMinor === 0n);

    const insights = generateDeterministicInsights({
      asOf: asOf.toISOString(),
      currency: household.currency,
      currentTotalSpendMinor: totalSpend,
      priorTotalSpendMinor: priorTotalSpend,
      categories: expenseCategories,
      memberWork: activeMemberIds.map((id) => ({
        member_id: id,
        display_name: memberNames.get(id) ?? 'Member',
        completed_points: workByMember.get(id)?.points ?? 0,
      })),
      totalCompletedOccurrences: totalCompleted,
      lateCompletedCount: lateCount,
      currentOverdueCount: overdueCurrentCount,
      relevantOccurrencesCount,
      taskSwapRates,
      allMemberNetsZero,
      hasMembers: activeMemberIds.length > 0,
    });

    const kpis = {
      household_spend_minor: totalSpend,
      prior_household_spend_minor: priorTotalSpend,
      spend_delta_minor: spendDelta,
      spend_delta_pct: spendDeltaPct,
      my_allocated_minor: allocatedAccum.get(actor.membershipId) ?? 0,
      my_fronted_minor: frontedAccum.get(actor.membershipId) ?? 0,
      my_current_net_minor: currentNetMap.get(actor.membershipId) ?? 0,
      completed_tasks_count: totalCompleted,
      on_time_count: onTimeCount,
      late_count: lateCount,
      overdue_current_count: overdueCurrentCount,
      on_time_rate: totalCompleted > 0 ? Number((onTimeCount / totalCompleted).toFixed(4)) : null,
    };

    return {
      range,
      timezone: household.timezone,
      currency: household.currency,
      asOf,
      kpis,
      expenseTrend,
      expenseCategories,
      memberFinancials,
      topExpenses,
      responsibilityMix,
      completionStatus,
      swapTrend,
      heatmap,
      balanceScore,
      insights,
    };
  }
}
