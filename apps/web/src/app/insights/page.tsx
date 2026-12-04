'use client';

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Info,
  Lightbulb,
  Receipt,
  Scale,
  TrendingUp,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { useHousehold } from '@/components/household-context';
import {
  ActivityHeatmap,
  CategoryBreakdownChart,
  FrontedVsAllocatedChart,
  ResponsibilityMixChart,
  SpendingTrendChart,
} from '@/components/ui/charts';
import { CardSkeleton } from '@/components/ui/skeleton';
import {
  apiFetch,
  type AnalyticsOverviewDto,
  type ExpenseAnalyticsDto,
  type ResponsibilityAnalyticsDto,
} from '@/lib/api';
import {
  EXPENSE_CATEGORY_META,
  formatMoney,
  formatTimestamp,
  shiftLocalDate,
  todayInTimezone,
} from '@/lib/format';

type RangePreset = 'month' | '30d' | '90d';
type InsightsTab = 'overview' | 'spending' | 'responsibilities';

export default function InsightsPage() {
  const { activeHousehold, activeHouseholdId } = useHousehold();
  const tz = activeHousehold?.household.timezone ?? 'America/New_York';
  const currency = activeHousehold?.household.currency ?? 'USD';
  const todayLocal = todayInTimezone(tz);

  const [preset, setPreset] = useState<RangePreset>('90d');
  const [tab, setTab] = useState<InsightsTab>('overview');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [expenseAnalytics, setExpenseAnalytics] = useState<ExpenseAnalyticsDto | null>(null);
  const [respAnalytics, setRespAnalytics] = useState<ResponsibilityAnalyticsDto | null>(null);

  const dateRange = (() => {
    if (preset === 'month') {
      return { from: `${todayLocal.slice(0, 7)}-01`, to: todayLocal };
    }
    if (preset === '30d') {
      return { from: shiftLocalDate(todayLocal, -29), to: todayLocal };
    }
    return { from: shiftLocalDate(todayLocal, -89), to: todayLocal };
  })();

  const loadAnalytics = useCallback(async () => {
    if (!activeHouseholdId) return;
    setLoading(true);
    try {
      const qs = `from=${dateRange.from}&to=${dateRange.to}`;
      const [ov, exp, resp] = await Promise.all([
        apiFetch<AnalyticsOverviewDto>(`/households/${activeHouseholdId}/analytics/overview?${qs}`),
        apiFetch<ExpenseAnalyticsDto>(`/households/${activeHouseholdId}/analytics/expenses?${qs}`),
        apiFetch<ResponsibilityAnalyticsDto>(
          `/households/${activeHouseholdId}/analytics/responsibilities?${qs}`,
        ),
      ]);
      setOverview(ov);
      setExpenseAnalytics(exp);
      setRespAnalytics(resp);
    } catch {
      // Ignore navigation-aborted requests
    } finally {
      setLoading(false);
    }
  }, [activeHouseholdId, dateRange.from, dateRange.to]);

  useEffect(() => {
    if (activeHouseholdId) void loadAnalytics();
  }, [activeHouseholdId, loadAnalytics]);

  const kpis = overview?.kpis;
  const balanceScore = overview?.balance_score;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header + Range Selector */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">Insights</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              {dateRange.from} to {dateRange.to} · {currency} · {tz}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
            {(
              [
                { id: 'month', label: 'This month' },
                { id: '30d', label: '30 days' },
                { id: '90d', label: '90 days' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setPreset(r.id)}
                className={`min-h-8 rounded-lg px-3 text-xs font-medium transition ${
                  preset === r.id
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'overview', label: 'Overview', icon: BarChart3 },
              { id: 'spending', label: 'Spending', icon: Receipt },
              { id: 'responsibilities', label: 'Tasks', icon: Activity },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-medium transition-colors duration-75 ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {loading || !overview || !expenseAnalytics || !respAnalytics ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CardSkeleton lines={3} />
            <CardSkeleton lines={3} />
          </div>
        ) : (
          <div className="space-y-5">
            {/* KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="tt-card p-4">
                <p className="text-[11px] font-medium text-[var(--ink-muted)]">Household shared</p>
                <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-[-0.02em]">
                  {formatMoney(kpis!.household_spend_minor, currency)}
                </p>
                <p className="tabular-nums mt-1 flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                  {kpis!.spend_delta_pct !== null ? (
                    <>
                      {kpis!.spend_delta_minor >= 0 ? (
                        <ArrowUpRight className="h-3 w-3 text-[var(--warn)]" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3 text-[var(--accent)]" />
                      )}
                      {kpis!.spend_delta_pct > 0
                        ? `+${kpis!.spend_delta_pct}%`
                        : `${kpis!.spend_delta_pct}%`}{' '}
                      vs prior
                    </>
                  ) : (
                    `Prior: ${formatMoney(kpis!.prior_household_spend_minor, currency)}`
                  )}
                </p>
              </div>

              <div className="tt-card p-4">
                <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                  My household share
                </p>
                <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-[-0.02em]">
                  {formatMoney(kpis!.my_allocated_minor, currency)}
                </p>
                <p className="tabular-nums mt-1 text-[11px] text-[var(--ink-secondary)]">
                  I paid {formatMoney(kpis!.my_fronted_minor, currency)}
                </p>
              </div>

              <div className="tt-card p-4">
                <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                  On-time completion
                </p>
                <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-[-0.02em]">
                  {kpis!.on_time_rate !== null ? `${Math.round(kpis!.on_time_rate * 100)}%` : '—'}
                </p>
                <p className="tabular-nums mt-1 text-[11px] text-[var(--ink-secondary)]">
                  {kpis!.on_time_count} on time · {kpis!.late_count} late
                </p>
              </div>

              <div className="tt-card p-4">
                <p className="text-[11px] font-medium text-[var(--ink-muted)]">Workload balance</p>
                <p className="tabular-nums mt-1.5 text-xl font-semibold tracking-[-0.02em]">
                  {balanceScore?.status === 'computed' ? `${balanceScore.score}/100` : 'Low sample'}
                </p>
                <p className="tabular-nums mt-1 text-[11px] text-[var(--ink-secondary)]">
                  {balanceScore?.status === 'computed'
                    ? `${balanceScore.completed_count} completions · descriptive`
                    : `${balanceScore?.completed_count ?? 0}/10 completions needed`}
                </p>
              </div>
            </div>

            {/* Deterministic Insights Strip */}
            {overview.insights.length > 0 && tab === 'overview' && (
              <section className="tt-card space-y-3 p-5">
                <div className="flex items-center gap-2">
                  <Lightbulb className="h-4 w-4 text-[var(--info)]" />
                  <h2 className="text-sm font-semibold">Deterministic household insights</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {overview.insights.map((ins) => (
                    <div
                      key={ins.code}
                      className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--ink-primary)]">
                          {ins.title}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ins.severity === 'positive'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                              : ins.severity === 'attention'
                                ? 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'
                                : 'bg-[var(--info-soft)] text-[var(--info-ink)]'
                          }`}
                        >
                          {ins.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                        {ins.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* OVERVIEW TAB */}
            {tab === 'overview' && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="tt-card p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold">Shared spending over time</h2>
                      <p className="text-xs text-[var(--ink-muted)]">
                        Active expenses grouped by {overview.bucket}
                      </p>
                    </div>
                    <TrendingUp className="h-4 w-4 text-[var(--ink-muted)]" />
                  </div>
                  <SpendingTrendChart data={overview.expense_trend} currency={currency} />
                </section>

                <section className="tt-card p-5">
                  <div className="mb-4">
                    <h2 className="text-sm font-semibold">Where shared money goes</h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Exact category totals reconciling to period spend
                    </p>
                  </div>
                  <CategoryBreakdownChart
                    categories={overview.expense_categories}
                    totalMinor={overview.kpis.household_spend_minor}
                    currency={currency}
                  />
                </section>

                <section className="tt-card p-5">
                  <div className="mb-4">
                    <h2 className="text-sm font-semibold">Responsibilities completed by member</h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Credited to actual completer · away periods &amp; agreements explain variance
                    </p>
                  </div>
                  <ResponsibilityMixChart items={overview.responsibility_mix} />
                </section>

                <section className="tt-card p-5">
                  <div className="mb-4">
                    <h2 className="text-sm font-semibold">Completion status summary</h2>
                    <p className="text-xs text-[var(--ink-muted)]">
                      Historical completions alongside current overdue turns
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {overview.completion_status.map((item) => {
                      const labels: Record<string, { name: string; color: string; bg: string }> = {
                        ON_TIME: {
                          name: 'Completed on time',
                          color: 'var(--accent-ink)',
                          bg: 'var(--accent-soft)',
                        },
                        LATE: {
                          name: 'Completed late',
                          color: 'var(--info-ink)',
                          bg: 'var(--info-soft)',
                        },
                        SKIPPED: {
                          name: 'Explicitly skipped',
                          color: 'var(--ink-secondary)',
                          bg: 'var(--bg-subtle)',
                        },
                        OVERDUE_CURRENT: {
                          name: 'Currently overdue',
                          color: 'var(--warn-ink)',
                          bg: 'var(--warn-soft)',
                        },
                      };
                      const meta = labels[item.status]!;
                      return (
                        <div
                          key={item.status}
                          className="rounded-2xl p-3.5"
                          style={{ backgroundColor: meta.bg }}
                        >
                          <p className="text-[11px] font-medium" style={{ color: meta.color }}>
                            {meta.name}
                          </p>
                          <p
                            className="tabular-nums mt-1 text-2xl font-semibold"
                            style={{ color: meta.color }}
                          >
                            {item.count}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* SPENDING TAB */}
            {tab === 'spending' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Spending trend</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Compared against {expenseAnalytics.prior_from} – {expenseAnalytics.prior_to}
                    </p>
                    <SpendingTrendChart data={expenseAnalytics.expense_trend} currency={currency} />
                  </section>

                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Category mix</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">Excludes voided expenses</p>
                    <CategoryBreakdownChart
                      categories={expenseAnalytics.expense_categories}
                      totalMinor={expenseAnalytics.total_spend_minor}
                      currency={currency}
                    />
                  </section>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Fronted vs allocated share</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Who paid upfront compared to each member’s split share
                    </p>
                    <FrontedVsAllocatedChart
                      members={expenseAnalytics.member_financials}
                      currency={currency}
                    />
                  </section>

                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Largest shared expenses</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Top active expenses in the selected date range
                    </p>
                    {expenseAnalytics.top_expenses.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                        No expenses in this range.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--border-hairline)]">
                        {expenseAnalytics.top_expenses.map((exp) => (
                          <li
                            key={exp.id}
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[var(--ink-primary)]">
                                {exp.description}
                              </p>
                              <p className="text-[11px] text-[var(--ink-muted)]">
                                {EXPENSE_CATEGORY_META[exp.category]?.shortLabel ?? exp.category} ·
                                Paid by {exp.payer_display_name} ·{' '}
                                {formatTimestamp(exp.occurred_at, tz)}
                              </p>
                            </div>
                            <span className="tabular-nums shrink-0 font-semibold text-[var(--ink-primary)]">
                              {formatMoney(exp.amount_minor, currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* RESPONSIBILITIES TAB */}
            {tab === 'responsibilities' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Member contributions</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Completed responsibilities credited to actual completer
                    </p>
                    <ResponsibilityMixChart items={respAnalytics.responsibility_mix} />
                  </section>

                  <section className="tt-card flex flex-col justify-between p-5">
                    <div>
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold">Workload balance score</h2>
                        <Scale className="h-4 w-4 text-[var(--ink-muted)]" />
                      </div>
                      <p className="mt-1 text-xs text-[var(--ink-muted)]">
                        Normalized equality index (100 = even split across active members)
                      </p>

                      {respAnalytics.balance_score.status === 'computed' ? (
                        <div className="mt-5 flex items-baseline gap-2">
                          <span className="tabular-nums text-4xl font-semibold tracking-[-0.03em] text-[var(--accent-ink)]">
                            {respAnalytics.balance_score.score}
                          </span>
                          <span className="text-sm text-[var(--ink-muted)]">/ 100</span>
                        </div>
                      ) : (
                        <div className="mt-4 rounded-2xl bg-[var(--bg-canvas)] p-4 text-xs text-[var(--ink-secondary)]">
                          <p className="font-semibold text-[var(--ink-primary)]">
                            Insufficient data for score
                          </p>
                          <p className="mt-1">
                            Requires at least 2 active members and 10 completed turns (currently{' '}
                            {respAnalytics.balance_score.completed_count}).
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="mt-5 flex items-start gap-2 rounded-xl bg-[var(--bg-canvas)] p-3 text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                      <span>
                        Descriptive only — away periods, custom agreements, and fixed assignments
                        can make unequal counts completely intentional.
                      </span>
                    </div>
                  </section>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Daily schedule heatmap</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Recent household-local days ({tz})
                    </p>
                    <ActivityHeatmap days={respAnalytics.heatmap} />
                  </section>

                  <section className="tt-card p-5">
                    <h2 className="mb-1 text-sm font-semibold">Swap &amp; cover activity</h2>
                    <p className="mb-4 text-xs text-[var(--ink-muted)]">
                      Requests created and acceptance ratio by {respAnalytics.bucket}
                    </p>
                    {respAnalytics.swap_trend.every((s) => s.request_count === 0) ? (
                      <div className="flex flex-col items-center py-8 text-center">
                        <CheckCircle2 className="h-5 w-5 text-[var(--accent)]" />
                        <p className="mt-2 text-xs text-[var(--ink-muted)]">
                          No swap requests in this period.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {respAnalytics.swap_trend
                          .filter((s) => s.request_count > 0)
                          .map((point) => (
                            <div
                              key={point.bucket_key}
                              className="flex items-center justify-between rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                            >
                              <span className="font-medium">{point.label}</span>
                              <span className="tabular-nums text-[var(--ink-secondary)]">
                                {point.request_count} req · {point.accepted_count} accepted
                                {point.acceptance_rate !== null
                                  ? ` (${Math.round(point.acceptance_rate * 100)}%)`
                                  : ''}
                              </span>
                            </div>
                          ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
