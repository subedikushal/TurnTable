'use client';

import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Lightbulb,
  Plus,
  Receipt,
  Sparkles,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/app-shell';
import { useHousehold } from '@/components/household-context';
import { MemberAvatar } from '@/components/ui/avatar';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import {
  apiFetch,
  ApiProblemError,
  type ActivityEventDto,
  type ActivityListResponseDto,
  type AnalyticsOverviewDto,
  type SwapRequestDto,
  type SwapRequestListResponseDto,
  type TaskOccurrenceDto,
} from '@/lib/api';
import {
  formatActivitySummary,
  formatLocalDateShort,
  formatMoney,
  formatTimeOnly,
  formatTimestamp,
  shiftLocalDate,
  todayInTimezone,
} from '@/lib/format';

export default function HomePage() {
  const {
    loading: hhLoading,
    me,
    activeHousehold,
    activeHouseholdId,
    myMemberId,
    balances,
    memberNameById,
    memberAvatarById,
    refreshHouseholdData,
  } = useHousehold();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [occurrences, setOccurrences] = useState<TaskOccurrenceDto[]>([]);
  const [inboxSwaps, setInboxSwaps] = useState<SwapRequestDto[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityEventDto[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const tz = activeHousehold?.household.timezone ?? 'America/New_York';
  const currency = activeHousehold?.household.currency ?? 'USD';
  const todayLocal = todayInTimezone(tz);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!activeHouseholdId) return;
      if (!silent) setLoading(true);
      try {
        const from = shiftLocalDate(todayLocal, -14);
        const to = shiftLocalDate(todayLocal, 1);
        const [occRes, swapRes, actRes, ovRes] = await Promise.all([
          apiFetch<TaskOccurrenceDto[]>(
            `/households/${activeHouseholdId}/task-occurrences?from=${from}&to=${to}`,
          ),
          apiFetch<SwapRequestListResponseDto>(
            `/households/${activeHouseholdId}/swap-requests?scope=inbox&status=PENDING&limit=5`,
          ),
          apiFetch<ActivityListResponseDto>(`/households/${activeHouseholdId}/activity?limit=5`),
          apiFetch<AnalyticsOverviewDto>(
            `/households/${activeHouseholdId}/analytics/overview`,
          ).catch(() => null),
        ]);
        setOccurrences(occRes);
        setInboxSwaps(swapRes.items);
        setRecentActivity(actRes.items);
        setOverview(ovRes);
      } catch {
        // Ignore navigation-aborted requests
      } finally {
        setLoading(false);
      }
    },
    [activeHouseholdId, todayLocal],
  );

  useEffect(() => {
    if (activeHouseholdId) {
      void loadDashboard();
    }
  }, [activeHouseholdId, loadDashboard]);

  const completeOccurrence = async (occ: TaskOccurrenceDto) => {
    setBusyId(occ.id);
    try {
      await apiFetch<TaskOccurrenceDto>(`/task-occurrences/${occ.id}/complete`, {
        method: 'POST',
        idempotent: true,
      });
      toast(`Completed “${occ.task_title}”`);
      await Promise.all([loadDashboard(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Could not complete task', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const decideSwap = async (swapId: string, decision: 'accept' | 'decline') => {
    setBusyId(swapId);
    try {
      await apiFetch<SwapRequestDto>(`/swap-requests/${swapId}/${decision}`, {
        method: 'POST',
        idempotent: true,
      });
      toast(decision === 'accept' ? 'Swap accepted' : 'Request declined');
      await Promise.all([loadDashboard(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Could not update request', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const myActionable = occurrences.filter(
    (occ) =>
      occ.status === 'SCHEDULED' &&
      occ.current_assignee_member_id === myMemberId &&
      (occ.is_overdue || occ.local_date === todayLocal),
  );

  const householdToday = occurrences.filter(
    (occ) =>
      occ.local_date === todayLocal &&
      occ.current_assignee_member_id !== myMemberId &&
      occ.status !== 'CANCELED',
  );

  const myNet = balances?.my_net_minor ?? 0;
  const featuredInsight = overview?.insights[0] ?? null;

  const firstName = me?.user.display_name.split(' ')[0] ?? 'there';

  return (
    <AppShell>
      {hhLoading || !activeHousehold ? (
        <div className="space-y-4">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={3} />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Calm Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)]">
                {formatLocalDateShort(todayLocal)} · {activeHousehold.household.name}
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)] sm:text-[26px]">
                Good day, {firstName}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              <Link href="/tasks?new=1" className="tt-btn-secondary min-h-10 px-3.5 text-xs">
                <Plus className="h-3.5 w-3.5" /> New task
              </Link>
              <Link href="/expenses?new=1" className="tt-btn-primary min-h-10 px-3.5 text-xs">
                <Receipt className="h-3.5 w-3.5" /> Add expense
              </Link>
            </div>
          </div>

          {/* Primary Balance + Incoming Requests Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Balance Hero Card */}
            <section className="tt-card flex flex-col justify-between p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                    <Wallet className="h-3.5 w-3.5" /> Your net balance
                  </span>
                  <p
                    className={`tabular-nums mt-2 text-2xl font-semibold tracking-[-0.03em] ${
                      myNet > 0
                        ? 'text-[var(--accent-ink)]'
                        : myNet < 0
                          ? 'text-[var(--warn-ink)]'
                          : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    {myNet > 0
                      ? `You are owed ${formatMoney(myNet, currency)}`
                      : myNet < 0
                        ? `You owe ${formatMoney(Math.abs(myNet), currency)}`
                        : 'Settled up'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--ink-muted)]">
                    {myNet === 0
                      ? 'No outstanding transfers needed right now.'
                      : 'Calculated from active shared expenses and settlements.'}
                  </p>
                </div>
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                    myNet > 0
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                      : myNet < 0
                        ? 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {myNet === 0 ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Wallet className="h-5 w-5" />
                  )}
                </span>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[var(--border-hairline)] pt-3.5">
                <span className="tabular-nums text-xs text-[var(--ink-secondary)]">
                  {overview
                    ? `This month shared: ${formatMoney(overview.kpis.household_spend_minor, currency)}`
                    : `Currency: ${currency}`}
                </span>
                <Link
                  href="/expenses?tab=balances"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-ink)] hover:underline"
                >
                  {myNet !== 0 ? 'Settle up' : 'View balances'}{' '}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </section>

            {/* Pending Swap / Cover Requests */}
            <section className="tt-card flex flex-col justify-between p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                  <ArrowLeftRight className="h-3.5 w-3.5" /> Incoming requests
                </span>
                <Link
                  href="/tasks?tab=swaps"
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  Inbox ({inboxSwaps.length})
                </Link>
              </div>

              {loading ? (
                <div className="mt-3 h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
              ) : inboxSwaps.length === 0 ? (
                <div className="my-auto py-4">
                  <p className="text-sm font-medium text-[var(--ink-primary)]">
                    No pending requests
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    Swap or cover requests from roommates will appear here.
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {inboxSwaps.slice(0, 1).map((swap) => (
                    <div
                      key={swap.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[var(--ink-primary)]">
                            {memberNameById(swap.requested_by_member_id)} requested a{' '}
                            {swap.type === 'SWAP' ? 'turn swap' : 'cover'}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[var(--ink-secondary)]">
                            {swap.source_occurrence.task_title} ·{' '}
                            {formatLocalDateShort(swap.source_occurrence.local_date)}
                          </p>
                          {swap.message && (
                            <p className="mt-1 line-clamp-1 text-xs italic text-[var(--ink-muted)]">
                              “{swap.message}”
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--info-ink)]">
                          {swap.type}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === swap.id}
                          onClick={() => void decideSwap(swap.id, 'accept')}
                          className="tt-btn-primary min-h-9 flex-1 text-xs"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyId === swap.id}
                          onClick={() => void decideSwap(swap.id, 'decline')}
                          className="tt-btn-secondary min-h-9 flex-1 text-xs"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                  {inboxSwaps.length > 1 && (
                    <Link
                      href="/tasks?tab=swaps"
                      className="block text-center text-xs font-medium text-[var(--accent-ink)]"
                    >
                      +{inboxSwaps.length - 1} more pending request
                    </Link>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Your Turn Today (Actionable Responsibilities) */}
          <section className="tt-card p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                  Your responsibilities today
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Ordered by due time · missed tasks stay visible until resolved
                </p>
              </div>
              <Link
                href="/tasks"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
              >
                All tasks <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {loading ? (
              <div className="mt-4 space-y-2.5">
                <div className="h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
                <div className="h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
              </div>
            ) : myActionable.length === 0 ? (
              <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-hairline)] py-8 text-center">
                <Sparkles className="h-5 w-5 text-[var(--accent)]" />
                <p className="mt-2 text-sm font-medium text-[var(--ink-primary)]">
                  All caught up for today
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  You have no overdue or remaining turns assigned to you today.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border-hairline)]">
                {myActionable.map((occ) => (
                  <li
                    key={occ.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        disabled={busyId === occ.id}
                        onClick={() => void completeOccurrence(occ)}
                        aria-label={`Mark ${occ.task_title} complete`}
                        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-[var(--border-strong)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
                      >
                        {busyId === occ.id && (
                          <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-[var(--ink-primary)]">
                            {occ.task_title}
                          </span>
                          {occ.is_overdue && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                              <AlertTriangle className="h-2.5 w-2.5" /> Overdue
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                          <Clock className="h-3 w-3" />
                          {occ.due_mode === 'ALL_DAY'
                            ? `${formatLocalDateShort(occ.local_date)} · All day`
                            : `${formatLocalDateShort(occ.local_date)} · ${formatTimeOnly(occ.due_at, tz)}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/tasks?occ=${occ.id}`}
                        className="tt-btn-secondary min-h-9 px-3 text-xs"
                      >
                        Swap / Cover
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === occ.id}
                        onClick={() => void completeOccurrence(occ)}
                        className="tt-btn-primary min-h-9 px-3.5 text-xs"
                      >
                        <Check className="h-3.5 w-3.5" /> Done
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Secondary Two-Column Row: Household Today + Featured Insight + Recent Activity */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Household Today */}
            <section className="tt-card p-5">
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                Household today
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                Other roommates’ scheduled turns today
              </p>

              {loading ? (
                <div className="mt-4 h-20 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
              ) : householdToday.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--ink-muted)]">
                  No other turns scheduled for today.
                </p>
              ) : (
                <ul className="mt-3.5 space-y-2.5">
                  {householdToday.map((occ) => {
                    const assigneeName = memberNameById(occ.current_assignee_member_id);
                    return (
                      <li
                        key={occ.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-canvas)] px-3 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <MemberAvatar
                            name={assigneeName}
                            seed={occ.current_assignee_member_id ?? 'unassigned'}
                            avatarUrl={memberAvatarById(occ.current_assignee_member_id)}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[var(--ink-primary)]">
                              {occ.task_title}
                            </p>
                            <p className="text-[11px] text-[var(--ink-muted)]">
                              {assigneeName} ·{' '}
                              {occ.due_mode === 'ALL_DAY'
                                ? 'All day'
                                : formatTimeOnly(occ.due_at, tz)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            occ.status === 'COMPLETED'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                              : occ.is_overdue
                                ? 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                          }`}
                        >
                          {occ.status === 'COMPLETED'
                            ? 'Done'
                            : occ.is_overdue
                              ? 'Overdue'
                              : 'Scheduled'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* At most ONE high-value deterministic insight on Home (UX Spec Section 4) */}
              {featuredInsight && (
                <div className="mt-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-ink)]">
                      <Lightbulb className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[var(--ink-primary)]">
                        {featuredInsight.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
                        {featuredInsight.summary}
                      </p>
                      <Link
                        href="/insights"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-ink)]"
                      >
                        Explore insights <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Recent Activity */}
            <section className="tt-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                    Recent activity
                  </h2>
                  <p className="text-xs text-[var(--ink-muted)]">Audited household updates</p>
                </div>
                <Link
                  href="/household?tab=activity"
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  Full feed
                </Link>
              </div>

              {loading ? (
                <div className="mt-4 space-y-2.5">
                  <div className="h-10 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
                  <div className="h-10 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
                </div>
              ) : recentActivity.length === 0 ? (
                <p className="mt-4 text-xs text-[var(--ink-muted)]">No activity yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-[var(--border-hairline)]">
                  {recentActivity.map((ev) => {
                    const actorName = ev.actor?.display_name ?? 'System';
                    return (
                      <li
                        key={ev.id}
                        className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0"
                      >
                        <MemberAvatar
                          name={actorName}
                          seed={ev.actor_member_id ?? 'system'}
                          avatarUrl={ev.actor?.avatar_url ?? memberAvatarById(ev.actor_member_id)}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs leading-snug text-[var(--ink-primary)]">
                            <span className="font-semibold">{actorName}</span>{' '}
                            <span className="text-[var(--ink-secondary)]">
                              {formatActivitySummary(ev.event_type, ev.metadata)}
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                            {formatTimestamp(ev.created_at, tz)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
