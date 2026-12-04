'use client';

import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Calendar,
  Check,
  Clock,
  Plane,
  Plus,
  Repeat,
  RotateCcw,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/app-shell';
import { useHousehold } from '@/components/household-context';
import { MemberAvatar } from '@/components/ui/avatar';
import { Sheet } from '@/components/ui/sheet';
import { CardSkeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import {
  apiFetch,
  ApiProblemError,
  type AwayPeriodDto,
  type SwapRequestDto,
  type SwapRequestListResponseDto,
  type TaskDto,
  type TaskOccurrenceDto,
} from '@/lib/api';
import {
  buildRRuleFromPreset,
  formatLocalDateShort,
  formatTimeOnly,
  previewNextAssignments,
  shiftLocalDate,
  todayInTimezone,
} from '@/lib/format';

type TasksTab = 'upcoming' | 'routines' | 'swaps' | 'away';
type FilterMode = 'all' | 'mine' | 'overdue' | 'completed';

const WEEKDAY_LABELS = [
  { num: 0, label: 'Sun' },
  { num: 1, label: 'Mon' },
  { num: 2, label: 'Tue' },
  { num: 3, label: 'Wed' },
  { num: 4, label: 'Thu' },
  { num: 5, label: 'Fri' },
  { num: 6, label: 'Sat' },
];

const REMINDER_PRESETS = [
  { minutes: 15, label: '15m before' },
  { minutes: 60, label: '1h before' },
  { minutes: 120, label: '2h before' },
  { minutes: 1440, label: '1d before' },
];

function TasksContent() {
  const searchParams = useSearchParams();
  const {
    activeHousehold,
    activeHouseholdId,
    members,
    myMemberId,
    isOwner,
    memberNameById,
    memberAvatarById,
    refreshHouseholdData,
  } = useHousehold();
  const { toast } = useToast();

  const tz = activeHousehold?.household.timezone ?? 'America/New_York';
  const todayLocal = todayInTimezone(tz);

  const initialTab = (searchParams.get('tab') as TasksTab | null) ?? 'upcoming';
  const [tab, setTab] = useState<TasksTab>(
    ['upcoming', 'routines', 'swaps', 'away'].includes(initialTab) ? initialTab : 'upcoming',
  );
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [occurrences, setOccurrences] = useState<TaskOccurrenceDto[]>([]);
  const [swaps, setSwaps] = useState<SwapRequestDto[]>([]);
  const [awayPeriods, setAwayPeriods] = useState<AwayPeriodDto[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Sheets
  const [taskSheetOpen, setTaskSheetOpen] = useState(searchParams.get('new') === '1');
  const [editingTask, setEditingTask] = useState<TaskDto | null>(null);
  const [selectedOcc, setSelectedOcc] = useState<TaskOccurrenceDto | null>(null);
  const [swapSheetOcc, setSwapSheetOcc] = useState<TaskOccurrenceDto | null>(null);
  const [awaySheetOpen, setAwaySheetOpen] = useState(false);

  // Task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [frequency, setFrequency] = useState<'ONCE' | 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY'>(
    'DAILY',
  );
  const [weekdays, setWeekdays] = useState<number[]>([1, 4]);
  const [startDate, setStartDate] = useState(todayLocal);
  const [dueMode, setDueMode] = useState<'ALL_DAY' | 'TIME'>('TIME');
  const [dueTime, setDueTime] = useState('19:00');
  const [strategy, setStrategy] = useState<'ROUND_ROBIN' | 'FIXED'>('ROUND_ROBIN');
  const [fixedMemberId, setFixedMemberId] = useState('');
  const [rotationIds, setRotationIds] = useState<string[]>([]);
  const [reminders, setReminders] = useState<number[]>([60]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Swap form state
  const [swapType, setSwapType] = useState<'SWAP' | 'COVER'>('SWAP');
  const [swapTargetMemberId, setSwapTargetMemberId] = useState('');
  const [swapTargetOccId, setSwapTargetOccId] = useState('');
  const [swapMessage, setSwapMessage] = useState('');

  // Away form state
  const [awayMemberId, setAwayMemberId] = useState('');
  const [awayStart, setAwayStart] = useState(shiftLocalDate(todayLocal, 1));
  const [awayEnd, setAwayEnd] = useState(shiftLocalDate(todayLocal, 3));
  const [awayReason, setAwayReason] = useState('');

  // Skip reason state
  const [skipReason, setSkipReason] = useState('');

  const loadData = useCallback(
    async (silent = false) => {
      if (!activeHouseholdId) return;
      if (!silent) setLoading(true);
      try {
        const from = shiftLocalDate(todayLocal, -14);
        const to = shiftLocalDate(todayLocal, 30);
        const [tasksRes, occsRes, swapsRes, awayRes] = await Promise.all([
          apiFetch<TaskDto[]>(`/households/${activeHouseholdId}/tasks?status=ALL`),
          apiFetch<TaskOccurrenceDto[]>(
            `/households/${activeHouseholdId}/task-occurrences?from=${from}&to=${to}`,
          ),
          apiFetch<SwapRequestListResponseDto>(
            `/households/${activeHouseholdId}/swap-requests?scope=all&limit=50`,
          ),
          apiFetch<AwayPeriodDto[]>(`/households/${activeHouseholdId}/away-periods`),
        ]);
        setTasks(tasksRes);
        setOccurrences(occsRes);
        setSwaps(swapsRes.items);
        setAwayPeriods(awayRes);

        const occParam = searchParams.get('occ');
        if (occParam) {
          const found = occsRes.find((o) => o.id === occParam);
          if (found) setSelectedOcc(found);
        }
      } catch {
        // Ignore navigation-aborted requests
      } finally {
        setLoading(false);
      }
    },
    [activeHouseholdId, searchParams, todayLocal],
  );

  useEffect(() => {
    if (activeHouseholdId) void loadData();
  }, [activeHouseholdId, loadData]);

  useEffect(() => {
    if (members.length > 0 && rotationIds.length === 0 && !editingTask) {
      setRotationIds(members.map((m) => m.id));
      setFixedMemberId(members[0]!.id);
    }
    if (myMemberId && !awayMemberId) {
      setAwayMemberId(myMemberId);
    }
  }, [members, myMemberId, rotationIds.length, editingTask, awayMemberId]);

  const openNewTask = () => {
    setEditingTask(null);
    setTaskTitle('');
    setTaskDesc('');
    setFrequency('DAILY');
    setWeekdays([1, 4]);
    setStartDate(todayLocal);
    setDueMode('TIME');
    setDueTime('19:00');
    setStrategy('ROUND_ROBIN');
    setFixedMemberId(members[0]?.id ?? '');
    setRotationIds(members.map((m) => m.id));
    setReminders([60]);
    setFormError(null);
    setTaskSheetOpen(true);
  };

  const openEditTask = (task: TaskDto) => {
    setEditingTask(task);
    setTaskTitle(task.title);
    setTaskDesc(task.description ?? '');
    if (!task.recurrence_rule) setFrequency('ONCE');
    else if (task.recurrence_rule.includes('FREQ=DAILY')) setFrequency('DAILY');
    else if (task.recurrence_rule.includes('MO,TU,WE,TH,FR')) setFrequency('WEEKDAYS');
    else if (task.recurrence_rule.includes('FREQ=MONTHLY')) setFrequency('MONTHLY');
    else setFrequency('WEEKLY');
    setStartDate(task.start_local_date);
    setDueMode(task.due_mode);
    setDueTime(task.due_local_time?.slice(0, 5) ?? '19:00');
    setStrategy(task.assignment_strategy);
    setFixedMemberId(task.fixed_assignee_member_id ?? members[0]?.id ?? '');
    setRotationIds(
      task.rotation_member_ids.length > 0 ? task.rotation_member_ids : members.map((m) => m.id),
    );
    setReminders(task.reminder_offsets_minutes);
    setFormError(null);
    setTaskSheetOpen(true);
  };

  const saveTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHouseholdId) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const rule = buildRRuleFromPreset(frequency, weekdays, startDate);
      const payload = {
        title: taskTitle.trim(),
        description: taskDesc.trim() || null,
        recurrence_rule: rule,
        start_local_date: startDate,
        timezone: tz,
        due_mode: dueMode,
        due_local_time: dueMode === 'TIME' ? dueTime : null,
        assignment_strategy: strategy,
        fixed_assignee_member_id: strategy === 'FIXED' ? fixedMemberId : null,
        rotation_member_ids: strategy === 'ROUND_ROBIN' ? rotationIds : [],
        reminder_offsets_minutes: reminders,
      };
      if (editingTask) {
        const res = await apiFetch<TaskDto>(`/tasks/${editingTask.id}`, {
          method: 'PATCH',
          body: { ...payload, expected_version: editingTask.version },
        });
        toast(
          res.preserved_modified_count
            ? `Updated task (${res.preserved_modified_count} swapped turns preserved)`
            : 'Task updated',
        );
      } else {
        await apiFetch<TaskDto>(`/households/${activeHouseholdId}/tasks`, {
          method: 'POST',
          idempotent: true,
          body: payload,
        });
        toast(`Created “${taskTitle.trim()}”`);
      }
      setTaskSheetOpen(false);
      await loadData(true);
    } catch (err) {
      setFormError(err instanceof ApiProblemError ? err.message : 'Unable to save task');
    } finally {
      setSubmitting(false);
    }
  };

  const archiveTask = async (task: TaskDto) => {
    setBusyId(task.id);
    try {
      await apiFetch<TaskDto>(`/tasks/${task.id}`, { method: 'DELETE', idempotent: true });
      toast(`Archived “${task.title}”`);
      await loadData(true);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to archive task', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const runOccurrenceAction = async (
    occ: TaskOccurrenceDto,
    action: 'complete' | 'reopen' | 'skip',
  ) => {
    setBusyId(occ.id);
    try {
      const updated = await apiFetch<TaskOccurrenceDto>(`/task-occurrences/${occ.id}/${action}`, {
        method: 'POST',
        idempotent: true,
        ...(action === 'skip' && skipReason.trim() ? { body: { reason: skipReason.trim() } } : {}),
      });
      toast(
        action === 'complete'
          ? `Completed “${occ.task_title}”`
          : action === 'reopen'
            ? `Reopened “${occ.task_title}”`
            : `Skipped “${occ.task_title}”`,
      );
      setSkipReason('');
      setSelectedOcc((prev) => (prev ? updated : null));
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Action failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openSwapSheet = (occ: TaskOccurrenceDto) => {
    setSelectedOcc(null);
    setSwapSheetOcc(occ);
    setSwapType('SWAP');
    const others = members.filter((m) => m.id !== myMemberId);
    setSwapTargetMemberId(others[0]?.id ?? '');
    setSwapTargetOccId('');
    setSwapMessage('');
    setFormError(null);
  };

  const eligibleSwapTargets = useMemo(() => {
    if (!swapSheetOcc) return [];
    const nowMs = Date.now();
    return occurrences.filter(
      (o) =>
        o.task_id === swapSheetOcc.task_id &&
        o.id !== swapSheetOcc.id &&
        o.status === 'SCHEDULED' &&
        new Date(o.due_at).getTime() > nowMs &&
        o.current_assignee_member_id !== null &&
        o.current_assignee_member_id !== myMemberId,
    );
  }, [swapSheetOcc, occurrences, myMemberId]);

  const submitSwap = async (event: FormEvent) => {
    event.preventDefault();
    if (!swapSheetOcc) return;
    setFormError(null);
    setSubmitting(true);
    try {
      let targetMemberId = swapTargetMemberId;
      if (swapType === 'SWAP') {
        const targetOcc = eligibleSwapTargets.find((o) => o.id === swapTargetOccId);
        if (!targetOcc || !targetOcc.current_assignee_member_id) {
          setFormError('Choose an upcoming occurrence assigned to another roommate to swap with.');
          setSubmitting(false);
          return;
        }
        targetMemberId = targetOcc.current_assignee_member_id;
      }
      await apiFetch<SwapRequestDto>(`/task-occurrences/${swapSheetOcc.id}/swap-requests`, {
        method: 'POST',
        idempotent: true,
        body: {
          type: swapType,
          target_member_id: targetMemberId,
          ...(swapType === 'SWAP' ? { target_occurrence_id: swapTargetOccId } : {}),
          ...(swapMessage.trim() ? { message: swapMessage.trim() } : {}),
        },
      });
      toast(swapType === 'SWAP' ? 'Swap request sent' : 'Cover request sent');
      setSwapSheetOcc(null);
      setSelectedOcc(null);
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      setFormError(err instanceof ApiProblemError ? err.message : 'Unable to send request');
    } finally {
      setSubmitting(false);
    }
  };

  const decideSwap = async (swapId: string, action: 'accept' | 'decline' | 'cancel') => {
    setBusyId(swapId);
    try {
      await apiFetch<SwapRequestDto>(`/swap-requests/${swapId}/${action}`, {
        method: 'POST',
        idempotent: true,
      });
      toast(
        action === 'accept'
          ? 'Request accepted'
          : action === 'decline'
            ? 'Request declined'
            : 'Request canceled',
      );
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Could not update request', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const createAway = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHouseholdId) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const created = await apiFetch<AwayPeriodDto>(
        `/households/${activeHouseholdId}/away-periods`,
        {
          method: 'POST',
          idempotent: true,
          body: {
            member_id: isOwner ? awayMemberId : myMemberId,
            start_date: awayStart,
            end_date: awayEnd,
            reason: awayReason.trim() || null,
          },
        },
      );
      const conflicts = created.conflicting_modified_occurrence_ids?.length ?? 0;
      toast(
        conflicts > 0
          ? `Away period added · ${conflicts} accepted swap(s) still need review`
          : 'Away period saved & upcoming turns updated',
        conflicts > 0 ? 'info' : 'success',
      );
      setAwaySheetOpen(false);
      setAwayReason('');
      await loadData(true);
    } catch (err) {
      setFormError(err instanceof ApiProblemError ? err.message : 'Unable to add away period');
    } finally {
      setSubmitting(false);
    }
  };

  const deleteAway = async (awayId: string) => {
    setBusyId(awayId);
    try {
      await apiFetch<AwayPeriodDto>(`/away-periods/${awayId}`, {
        method: 'DELETE',
        idempotent: true,
      });
      toast('Away period removed');
      await loadData(true);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Could not remove away period', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const calendarStrip = useMemo(
    () => Array.from({ length: 14 }, (_, idx) => shiftLocalDate(todayLocal, idx - 1)),
    [todayLocal],
  );

  const filteredOccurrences = useMemo(() => {
    return occurrences.filter((occ) => {
      if (occ.status === 'CANCELED') return false;
      if (selectedDay && occ.local_date !== selectedDay) return false;
      if (filter === 'mine') return occ.current_assignee_member_id === myMemberId;
      if (filter === 'overdue') return occ.is_overdue;
      if (filter === 'completed') return occ.status === 'COMPLETED';
      return occ.local_date >= shiftLocalDate(todayLocal, -1) || occ.is_overdue;
    });
  }, [occurrences, selectedDay, filter, myMemberId, todayLocal]);

  const groupedByDay = useMemo(() => {
    const map = new Map<string, TaskOccurrenceDto[]>();
    for (const occ of filteredOccurrences) {
      const list = map.get(occ.local_date) ?? [];
      list.push(occ);
      map.set(occ.local_date, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filteredOccurrences]);

  const pendingInboxCount = swaps.filter(
    (s) => s.status === 'PENDING' && s.target_member_id === myMemberId,
  ).length;

  const taskPreview = useMemo(
    () =>
      previewNextAssignments({
        startDate,
        frequency,
        weekdays,
        strategy,
        fixedMemberId,
        rotationMemberIds: rotationIds,
        count: 5,
      }),
    [startDate, frequency, weekdays, strategy, fixedMemberId, rotationIds],
  );

  const moveRotationMember = (idx: number, direction: -1 | 1) => {
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= rotationIds.length) return;
    const copy = [...rotationIds];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item!);
    setRotationIds(copy);
  };

  const toggleRotationMember = (memberId: string) => {
    setRotationIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const toggleReminder = (minutes: number) => {
    setReminders((prev) => {
      if (prev.includes(minutes)) return prev.filter((m) => m !== minutes);
      if (prev.length >= 3) return prev;
      return [...prev, minutes].sort((a, b) => a - b);
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">Tasks &amp; Turns</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              Rotating responsibilities, swap requests, and away periods
            </p>
          </div>
          <div className="flex items-center gap-2">
            {tab === 'away' ? (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setAwaySheetOpen(true);
                }}
                className="tt-btn-primary min-h-10 px-4 text-xs"
              >
                <Plane className="h-3.5 w-3.5" /> Add away period
              </button>
            ) : (
              <button
                type="button"
                onClick={openNewTask}
                className="tt-btn-primary min-h-10 px-4 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> New task
              </button>
            )}
          </div>
        </div>

        {/* Segmented Tab Switcher */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'upcoming', label: 'Schedule', icon: Calendar },
              { id: 'routines', label: 'Routines', icon: Repeat },
              { id: 'swaps', label: 'Swaps', icon: ArrowLeftRight, badge: pendingInboxCount },
              { id: 'away', label: 'Away', icon: Plane },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
                {item.label}
                {'badge' in item && item.badge > 0 && (
                  <span className="tabular-nums rounded-full bg-[var(--warn)] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {loading ? (
          <CardSkeleton lines={4} />
        ) : tab === 'upcoming' ? (
          <div className="space-y-4">
            {/* Compact 14-day Horizontal Calendar Strip */}
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className={`flex min-w-[60px] shrink-0 flex-col items-center justify-center rounded-2xl border px-3 py-2 text-xs font-medium transition ${
                  selectedDay === null
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                }`}
              >
                <span>All</span>
                <span className="text-[10px] opacity-75">days</span>
              </button>
              {calendarStrip.map((day) => {
                const isToday = day === todayLocal;
                const active = selectedDay === day;
                const label = formatLocalDateShort(day);
                const [dow, monthDay] = label.split(', ');
                const dayCount = occurrences.filter(
                  (o) => o.local_date === day && o.status === 'SCHEDULED',
                ).length;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => setSelectedDay(active ? null : day)}
                    className={`flex min-w-[64px] shrink-0 flex-col items-center rounded-2xl border px-2.5 py-2 text-xs transition ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : isToday
                          ? 'border-[var(--accent)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    <span className="text-[10px] font-medium uppercase opacity-75">{dow}</span>
                    <span className="tabular-nums mt-0.5 font-semibold">{monthDay}</span>
                    <span
                      className={`mt-1 h-1.5 w-1.5 rounded-full ${
                        dayCount > 0
                          ? active
                            ? 'bg-white'
                            : 'bg-[var(--accent)]'
                          : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Everyone' },
                  { id: 'mine', label: 'Assigned to me' },
                  { id: 'overdue', label: 'Overdue' },
                  { id: 'completed', label: 'Completed' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    filter === chip.id
                      ? 'bg-[var(--ink-primary)] text-[var(--bg-surface)]'
                      : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Grouped Occurrence List */}
            {groupedByDay.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <Calendar className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No matching turns in this window</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Try clearing filters or create a new rotating responsibility.
                </p>
                <button
                  type="button"
                  onClick={openNewTask}
                  className="tt-btn-secondary mt-4 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Create task
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedByDay.map(([day, items]) => (
                  <section key={day} className="space-y-2">
                    <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      {day === todayLocal
                        ? `Today · ${formatLocalDateShort(day)}`
                        : formatLocalDateShort(day)}
                    </h2>
                    <div className="tt-card divide-y divide-[var(--border-hairline)] overflow-hidden">
                      {items.map((occ) => {
                        const assignee = memberNameById(occ.current_assignee_member_id);
                        const swapped =
                          occ.nominal_assignee_member_id &&
                          occ.current_assignee_member_id &&
                          occ.nominal_assignee_member_id !== occ.current_assignee_member_id;
                        const canAct =
                          occ.status === 'SCHEDULED' &&
                          (occ.current_assignee_member_id === myMemberId || isOwner);
                        return (
                          <div
                            key={occ.id}
                            className="flex items-center justify-between gap-3 px-4 py-3.5 transition hover:bg-[var(--bg-canvas)]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              {canAct ? (
                                <button
                                  type="button"
                                  disabled={busyId === occ.id}
                                  onClick={() => void runOccurrenceAction(occ, 'complete')}
                                  aria-label={`Complete ${occ.task_title}`}
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-[var(--border-strong)] transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                />
                              ) : occ.status === 'COMPLETED' ? (
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                                  <Check className="h-3.5 w-3.5" />
                                </span>
                              ) : (
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--ink-muted)]">
                                  <Clock className="h-3.5 w-3.5" />
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => setSelectedOcc(occ)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`truncate text-sm font-medium ${
                                      occ.status === 'COMPLETED' || occ.status === 'SKIPPED'
                                        ? 'text-[var(--ink-muted)] line-through'
                                        : 'text-[var(--ink-primary)]'
                                    }`}
                                  >
                                    {occ.task_title}
                                  </span>
                                  {occ.is_overdue && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                                      <AlertTriangle className="h-2.5 w-2.5" /> Overdue
                                    </span>
                                  )}
                                  {!occ.current_assignee_member_id &&
                                    occ.status === 'SCHEDULED' && (
                                      <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                                        Unassigned
                                      </span>
                                    )}
                                  {swapped && (
                                    <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-ink)]">
                                      Swapped
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                                  {assignee} ·{' '}
                                  {occ.due_mode === 'ALL_DAY'
                                    ? 'All day'
                                    : formatTimeOnly(occ.due_at, tz)}
                                  {occ.status === 'SKIPPED' && occ.skip_reason
                                    ? ` · Skipped: ${occ.skip_reason}`
                                    : ''}
                                </p>
                              </button>
                            </div>

                            <MemberAvatar
                              name={assignee}
                              seed={occ.current_assignee_member_id ?? 'unassigned'}
                              avatarUrl={memberAvatarById(occ.current_assignee_member_id)}
                              size="sm"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : tab === 'routines' ? (
          <div className="space-y-3">
            {tasks.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <Repeat className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No tasks yet</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Create your first rotating or fixed household responsibility.
                </p>
                <button type="button" onClick={openNewTask} className="tt-btn-primary mt-4 text-xs">
                  <Plus className="h-3.5 w-3.5" /> Create first routine
                </button>
              </div>
            ) : (
              tasks.map((task) => {
                const canManage = isOwner || task.created_by_member_id === myMemberId;
                return (
                  <article
                    key={task.id}
                    className={`tt-card flex flex-wrap items-start justify-between gap-4 p-5 ${
                      task.status === 'ARCHIVED' ? 'opacity-65' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                          {task.title}
                        </h3>
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--ink-secondary)]">
                          {task.assignment_strategy === 'ROUND_ROBIN' ? 'Round-robin' : 'Fixed'}
                        </span>
                        {task.status === 'ARCHIVED' && (
                          <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                            Archived
                          </span>
                        )}
                      </div>
                      {task.description && (
                        <p className="text-xs text-[var(--ink-secondary)]">{task.description}</p>
                      )}
                      <p className="text-xs text-[var(--ink-muted)]">
                        {task.recurrence_rule ?? 'One-off'} ·{' '}
                        {task.due_mode === 'ALL_DAY'
                          ? 'All day'
                          : `Due ${task.due_local_time?.slice(0, 5)}`}
                        {' · '}
                        {task.assignment_strategy === 'ROUND_ROBIN'
                          ? task.rotation_member_ids.map((id) => memberNameById(id)).join(' → ')
                          : memberNameById(task.fixed_assignee_member_id)}
                      </p>
                    </div>
                    {canManage && task.status === 'ACTIVE' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditTask(task)}
                          className="tt-btn-secondary min-h-9 px-3 text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={() => void archiveTask(task)}
                          className="tt-btn-danger min-h-9 px-3 text-xs"
                        >
                          <Archive className="h-3.5 w-3.5" /> Archive
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        ) : tab === 'swaps' ? (
          <div className="space-y-3">
            {swaps.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <ArrowLeftRight className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No swap or cover requests yet</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Open any of your upcoming turns in Schedule to propose a swap or ask for cover.
                </p>
              </div>
            ) : (
              swaps.map((swap) => {
                const isTarget = swap.target_member_id === myMemberId;
                const isRequester = swap.requested_by_member_id === myMemberId;
                return (
                  <article key={swap.id} className="tt-card space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[var(--info-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--info-ink)]">
                            {swap.type}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                              swap.status === 'ACCEPTED'
                                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                                : swap.status === 'PENDING'
                                  ? 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'
                                  : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)]'
                            }`}
                          >
                            {swap.status}
                          </span>
                        </div>
                        <h3 className="mt-2 text-sm font-semibold text-[var(--ink-primary)]">
                          {swap.source_occurrence.task_title}
                        </h3>
                        <p className="mt-0.5 text-xs text-[var(--ink-secondary)]">
                          {memberNameById(swap.requested_by_member_id)} (
                          {formatLocalDateShort(swap.source_occurrence.local_date)}) →{' '}
                          {memberNameById(swap.target_member_id)}
                          {swap.target_occurrence
                            ? ` (${formatLocalDateShort(swap.target_occurrence.local_date)})`
                            : ' (cover)'}
                        </p>
                        {swap.message && (
                          <p className="mt-1.5 text-xs italic text-[var(--ink-muted)]">
                            “{swap.message}”
                          </p>
                        )}
                      </div>
                    </div>

                    {swap.status === 'PENDING' && (isTarget || isRequester) && (
                      <div className="flex items-center gap-2 border-t border-[var(--border-hairline)] pt-3">
                        {isTarget && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === swap.id}
                              onClick={() => void decideSwap(swap.id, 'accept')}
                              className="tt-btn-primary min-h-9 px-4 text-xs"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={busyId === swap.id}
                              onClick={() => void decideSwap(swap.id, 'decline')}
                              className="tt-btn-secondary min-h-9 px-4 text-xs"
                            >
                              Decline
                            </button>
                          </>
                        )}
                        {isRequester && (
                          <button
                            type="button"
                            disabled={busyId === swap.id}
                            onClick={() => void decideSwap(swap.id, 'cancel')}
                            className="tt-btn-danger min-h-9 px-4 text-xs"
                          >
                            Cancel request
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {awayPeriods.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <Plane className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No away periods scheduled</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Mark dates you’re out of town so round-robin automatically skips you without
                  losing fairness.
                </p>
                <button
                  type="button"
                  onClick={() => setAwaySheetOpen(true)}
                  className="tt-btn-primary mt-4 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Add away period
                </button>
              </div>
            ) : (
              awayPeriods.map((period) => {
                const canDelete = isOwner || period.member_id === myMemberId;
                const name = memberNameById(period.member_id);
                return (
                  <div
                    key={period.id}
                    className="tt-card flex items-center justify-between gap-3 p-4"
                  >
                    <div className="flex items-center gap-3">
                      <MemberAvatar
                        name={name}
                        seed={period.member_id}
                        avatarUrl={memberAvatarById(period.member_id)}
                        size="sm"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink-primary)]">{name}</p>
                        <p className="text-xs text-[var(--ink-secondary)]">
                          {formatLocalDateShort(period.start_date)} –{' '}
                          {formatLocalDateShort(period.end_date)}
                        </p>
                        {period.reason && (
                          <p className="text-xs text-[var(--ink-muted)]">{period.reason}</p>
                        )}
                      </div>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        disabled={busyId === period.id}
                        onClick={() => void deleteAway(period.id)}
                        aria-label="Remove away period"
                        className="tt-btn-danger min-h-9 px-3 text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* S08 Occurrence Detail Sheet */}
      <Sheet
        open={selectedOcc !== null}
        onClose={() => setSelectedOcc(null)}
        title={selectedOcc?.task_title ?? 'Task occurrence'}
        subtitle={
          selectedOcc
            ? `${formatLocalDateShort(selectedOcc.local_date)} · ${
                selectedOcc.due_mode === 'ALL_DAY'
                  ? 'All day'
                  : formatTimeOnly(selectedOcc.due_at, tz)
              }`
            : undefined
        }
      >
        {selectedOcc && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-[var(--bg-canvas)] p-4 text-xs">
              <div>
                <p className="text-[var(--ink-muted)]">Current assignee</p>
                <p className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {memberNameById(selectedOcc.current_assignee_member_id)}
                </p>
              </div>
              <div>
                <p className="text-[var(--ink-muted)]">Nominal rotation</p>
                <p className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {memberNameById(selectedOcc.nominal_assignee_member_id)}
                </p>
              </div>
              <div>
                <p className="text-[var(--ink-muted)]">Status</p>
                <p className="mt-1 font-semibold text-[var(--ink-primary)]">
                  {selectedOcc.is_overdue ? 'OVERDUE' : selectedOcc.status}
                </p>
              </div>
              <div>
                <p className="text-[var(--ink-muted)]">Version</p>
                <p className="tabular-nums mt-1 font-semibold text-[var(--ink-primary)]">
                  v{selectedOcc.version}
                </p>
              </div>
            </div>

            {selectedOcc.status === 'SCHEDULED' &&
              (selectedOcc.current_assignee_member_id === myMemberId || isOwner) && (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={busyId === selectedOcc.id}
                    onClick={() => void runOccurrenceAction(selectedOcc, 'complete')}
                    className="tt-btn-primary w-full"
                  >
                    <Check className="h-4 w-4" /> Mark complete
                  </button>

                  {selectedOcc.current_assignee_member_id === myMemberId &&
                    new Date(selectedOcc.due_at).getTime() > Date.now() && (
                      <button
                        type="button"
                        onClick={() => openSwapSheet(selectedOcc)}
                        className="tt-btn-secondary w-full"
                      >
                        <ArrowLeftRight className="h-4 w-4" /> Request swap or cover
                      </button>
                    )}

                  <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
                    <input
                      value={skipReason}
                      onChange={(e) => setSkipReason(e.target.value)}
                      placeholder="Optional reason for skipping…"
                      className="tt-input text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyId === selectedOcc.id}
                      onClick={() => void runOccurrenceAction(selectedOcc, 'skip')}
                      className="tt-btn-secondary w-full text-xs"
                    >
                      <SkipForward className="h-3.5 w-3.5" /> Skip this turn
                    </button>
                  </div>
                </div>
              )}

            {selectedOcc.status === 'COMPLETED' &&
              (selectedOcc.completed_by_member_id === myMemberId || isOwner) && (
                <button
                  type="button"
                  disabled={busyId === selectedOcc.id}
                  onClick={() => void runOccurrenceAction(selectedOcc, 'reopen')}
                  className="tt-btn-secondary w-full"
                >
                  <RotateCcw className="h-4 w-4" /> Reopen occurrence
                </button>
              )}
          </div>
        )}
      </Sheet>

      {/* S09 Request Swap / Cover Sheet */}
      <Sheet
        open={swapSheetOcc !== null}
        onClose={() => setSwapSheetOcc(null)}
        title="Request swap or cover"
        subtitle={
          swapSheetOcc
            ? `${swapSheetOcc.task_title} · ${formatLocalDateShort(swapSheetOcc.local_date)}`
            : undefined
        }
      >
        <form onSubmit={submitSwap} className="space-y-4">
          {formError && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-subtle)] p-1">
            {(['SWAP', 'COVER'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSwapType(t)}
                className={`min-h-9 rounded-lg text-xs font-semibold transition ${
                  swapType === t
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                {t === 'SWAP' ? 'Trade turns (Swap)' : 'Ask to cover'}
              </button>
            ))}
          </div>

          {swapType === 'SWAP' ? (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Choose a future turn to trade with
              </label>
              {eligibleSwapTargets.length === 0 ? (
                <p className="rounded-xl bg-[var(--bg-canvas)] p-3 text-xs text-[var(--ink-muted)]">
                  No upcoming turns of this task are assigned to another roommate. Switch to “Ask to
                  cover” instead.
                </p>
              ) : (
                <select
                  required
                  value={swapTargetOccId}
                  onChange={(e) => setSwapTargetOccId(e.target.value)}
                  className="tt-input"
                >
                  <option value="">Select roommate’s turn…</option>
                  {eligibleSwapTargets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {formatLocalDateShort(o.local_date)} ·{' '}
                      {memberNameById(o.current_assignee_member_id)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Ask roommate to cover
              </label>
              <select
                required
                value={swapTargetMemberId}
                onChange={(e) => setSwapTargetMemberId(e.target.value)}
                className="tt-input"
              >
                {members
                  .filter((m) => m.id !== myMemberId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.user.display_name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Note (optional)
            </label>
            <input
              maxLength={300}
              value={swapMessage}
              onChange={(e) => setSwapMessage(e.target.value)}
              placeholder="e.g. Working late Thursday — thanks!"
              className="tt-input"
            />
          </div>

          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting
              ? 'Sending…'
              : swapType === 'SWAP'
                ? 'Send swap request'
                : 'Send cover request'}
          </button>
        </form>
      </Sheet>

      {/* S07 Create / Edit Task Sheet */}
      <Sheet
        open={taskSheetOpen}
        onClose={() => setTaskSheetOpen(false)}
        title={editingTask ? 'Edit responsibility' : 'New responsibility'}
        subtitle="Swaps and completed history remain preserved when schedules change"
      >
        <form onSubmit={saveTask} className="space-y-4">
          {formError && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]">
              {formError}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Title
            </label>
            <input
              required
              maxLength={120}
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Take out trash & recycling"
              className="tt-input"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Notes (optional)
            </label>
            <input
              maxLength={1000}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              placeholder="Any helpful household instructions"
              className="tt-input"
            />
          </div>

          {/* Recurrence Preset */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Schedule
            </label>
            <div className="grid grid-cols-5 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {(
                [
                  { id: 'ONCE', label: 'Once' },
                  { id: 'DAILY', label: 'Daily' },
                  { id: 'WEEKDAYS', label: 'Wkdays' },
                  { id: 'WEEKLY', label: 'Weekly' },
                  { id: 'MONTHLY', label: 'Monthly' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFrequency(preset.id)}
                  className={`min-h-9 rounded-lg text-[11px] font-semibold transition ${
                    frequency === preset.id
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {frequency === 'WEEKLY' && (
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAY_LABELS.map((d) => {
                const active = weekdays.includes(d.num);
                return (
                  <button
                    key={d.num}
                    type="button"
                    onClick={() =>
                      setWeekdays((prev) =>
                        prev.includes(d.num) ? prev.filter((x) => x !== d.num) : [...prev, d.num],
                      )
                    }
                    className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Start date
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="tt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Due timing
              </label>
              <select
                value={dueMode}
                onChange={(e) => setDueMode(e.target.value as 'ALL_DAY' | 'TIME')}
                className="tt-input"
              >
                <option value="TIME">Specific time</option>
                <option value="ALL_DAY">All day</option>
              </select>
            </div>
          </div>

          {dueMode === 'TIME' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Local due time ({tz})
              </label>
              <input
                type="time"
                required
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="tt-input"
              />
            </div>
          )}

          {/* Assignment Strategy */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-[var(--ink-secondary)]">
              Assignment
            </label>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-subtle)] p-1">
              <button
                type="button"
                onClick={() => setStrategy('ROUND_ROBIN')}
                className={`min-h-9 rounded-lg text-xs font-semibold ${
                  strategy === 'ROUND_ROBIN'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Rotate among members
              </button>
              <button
                type="button"
                onClick={() => setStrategy('FIXED')}
                className={`min-h-9 rounded-lg text-xs font-semibold ${
                  strategy === 'FIXED'
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                Always one member
              </button>
            </div>

            {strategy === 'FIXED' ? (
              <select
                value={fixedMemberId}
                onChange={(e) => setFixedMemberId(e.target.value)}
                className="tt-input"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.user.display_name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-1.5">
                {rotationIds.map((memberId, idx) => (
                  <div
                    key={memberId}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <span className="tabular-nums text-[var(--ink-muted)]">{idx + 1}.</span>
                      {memberNameById(memberId)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveRotationMember(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move up"
                        className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveRotationMember(idx, 1)}
                        disabled={idx === rotationIds.length - 1}
                        aria-label="Move down"
                        className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleRotationMember(memberId)}
                        disabled={rotationIds.length <= 1}
                        className="ml-1 text-[11px] text-[var(--warn-ink)] disabled:opacity-30"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
                {members
                  .filter((m) => !rotationIds.includes(m.id))
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleRotationMember(m.id)}
                      className="w-full rounded-xl border border-dashed border-[var(--border-strong)] py-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    >
                      + Include {m.user.display_name}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* Reminders */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Reminders (up to 3)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {REMINDER_PRESETS.map((r) => {
                const active = reminders.includes(r.minutes);
                return (
                  <button
                    key={r.minutes}
                    type="button"
                    onClick={() => toggleReminder(r.minutes)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] ring-1 ring-[var(--accent)]'
                        : 'border border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Next 5 Assignments Live Preview (UX Spec Section 5) */}
          {taskPreview.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Next {taskPreview.length} turns preview
              </p>
              <ul className="mt-2 space-y-1.5">
                {taskPreview.map((item) => (
                  <li key={item.localDate} className="flex items-center justify-between text-xs">
                    <span className="text-[var(--ink-secondary)]">
                      {formatLocalDateShort(item.localDate)}
                    </span>
                    <span className="font-medium text-[var(--ink-primary)]">
                      {memberNameById(item.memberId)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Saving…' : editingTask ? 'Save changes' : 'Create task'}
          </button>
        </form>
      </Sheet>

      {/* S11 Add Away Period Sheet */}
      <Sheet
        open={awaySheetOpen}
        onClose={() => setAwaySheetOpen(false)}
        title="Add away period"
        subtitle="Untouched future turns during these dates will automatically skip the away member"
      >
        <form onSubmit={createAway} className="space-y-4">
          {formError && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]">
              {formError}
            </div>
          )}
          {isOwner && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Member
              </label>
              <select
                value={awayMemberId}
                onChange={(e) => setAwayMemberId(e.target.value)}
                className="tt-input"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.user.display_name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Start date
              </label>
              <input
                type="date"
                required
                value={awayStart}
                onChange={(e) => setAwayStart(e.target.value)}
                className="tt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                End date
              </label>
              <input
                type="date"
                required
                value={awayEnd}
                onChange={(e) => setAwayEnd(e.target.value)}
                className="tt-input"
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Reason (optional)
            </label>
            <input
              maxLength={300}
              value={awayReason}
              onChange={(e) => setAwayReason(e.target.value)}
              placeholder="e.g. Conference travel"
              className="tt-input"
            />
          </div>
          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Saving…' : 'Save away period'}
          </button>
        </form>
      </Sheet>
    </AppShell>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksContent />
    </Suspense>
  );
}
