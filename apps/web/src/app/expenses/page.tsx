'use client';

import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Edit3,
  History,
  Plus,
  Receipt,
  Scale,
  Wallet,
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
  type ExpenseDto,
  type ExpenseListResponseDto,
  type SettlementDto,
  type SettlementListResponseDto,
  type SettlementSuggestionsResponseDto,
} from '@/lib/api';
import {
  EXPENSE_CATEGORY_LIST,
  EXPENSE_CATEGORY_META,
  formatMinorForInput,
  formatMoney,
  formatSignedMoney,
  formatTimestamp,
  parseMajorToMinor,
  previewSplits,
} from '@/lib/format';

type ExpensesTab = 'feed' | 'balances' | 'settlements';
type SplitMode = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

function ExpensesContent() {
  const searchParams = useSearchParams();
  const {
    activeHousehold,
    activeHouseholdId,
    members,
    myMemberId,
    isOwner,
    balances,
    memberNameById,
    memberAvatarById,
    refreshHouseholdData,
  } = useHousehold();
  const { toast } = useToast();

  const tz = activeHousehold?.household.timezone ?? 'America/New_York';
  const currency = activeHousehold?.household.currency ?? 'USD';

  const initialTab = (searchParams.get('tab') as ExpensesTab | null) ?? 'feed';
  const [tab, setTab] = useState<ExpensesTab>(
    ['feed', 'balances', 'settlements'].includes(initialTab) ? initialTab : 'feed',
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [includeVoided, setIncludeVoided] = useState(false);

  const [loading, setLoading] = useState(true);
  const [expenses, setExpenses] = useState<ExpenseDto[]>([]);
  const [suggestions, setSuggestions] = useState<SettlementSuggestionsResponseDto | null>(null);
  const [settlements, setSettlements] = useState<SettlementDto[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Sheets
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(searchParams.get('new') === '1');
  const [editingExpense, setEditingExpense] = useState<ExpenseDto | null>(null);
  const [detailExpense, setDetailExpense] = useState<ExpenseDto | null>(null);
  const [settleTarget, setSettleTarget] = useState<{
    payerId: string;
    receiverId: string;
    maxMinor: number;
  } | null>(null);

  // Expense form state
  const [amountStr, setAmountStr] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('GROCERIES');
  const [payerId, setPayerId] = useState('');
  const [occurredDate, setOccurredDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [splitMode, setSplitMode] = useState<SplitMode>('EQUAL');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [splitValues, setSplitValues] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Settle form state
  const [settleAmountStr, setSettleAmountStr] = useState('');
  const [settleNote, setSettleNote] = useState('');

  const loadData = useCallback(
    async (silent = false) => {
      if (!activeHouseholdId) return;
      if (!silent) setLoading(true);
      try {
        const statusParam = includeVoided ? 'ALL' : 'ACTIVE';
        const catParam = categoryFilter !== 'ALL' ? `&category=${categoryFilter}` : '';
        const [expRes, suggRes, setRes] = await Promise.all([
          apiFetch<ExpenseListResponseDto>(
            `/households/${activeHouseholdId}/expenses?limit=60&status=${statusParam}${catParam}`,
          ),
          apiFetch<SettlementSuggestionsResponseDto>(
            `/households/${activeHouseholdId}/settlement-suggestions`,
          ),
          apiFetch<SettlementListResponseDto>(
            `/households/${activeHouseholdId}/settlements?limit=50`,
          ),
        ]);
        setExpenses(expRes.items);
        setSuggestions(suggRes);
        setSettlements(setRes.items);
      } catch {
        // Ignore navigation-aborted requests
      } finally {
        setLoading(false);
      }
    },
    [activeHouseholdId, categoryFilter, includeVoided],
  );

  useEffect(() => {
    if (activeHouseholdId) void loadData();
  }, [activeHouseholdId, loadData]);

  useEffect(() => {
    if (members.length > 0 && participantIds.length === 0 && !editingExpense) {
      setParticipantIds(members.map((m) => m.id));
    }
    if (myMemberId && !payerId) {
      setPayerId(myMemberId);
    }
  }, [members, myMemberId, participantIds.length, editingExpense, payerId]);

  const openNewExpense = () => {
    setEditingExpense(null);
    setAmountStr('');
    setDescription('');
    setCategory('GROCERIES');
    setPayerId(myMemberId ?? members[0]?.id ?? '');
    setOccurredDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setSplitMode('EQUAL');
    setParticipantIds(members.map((m) => m.id));
    setSplitValues({});
    setFormError(null);
    setExpenseSheetOpen(true);
  };

  const openEditExpense = (expense: ExpenseDto) => {
    setDetailExpense(null);
    setEditingExpense(expense);
    setAmountStr(formatMinorForInput(expense.amount_minor, expense.currency));
    setDescription(expense.description);
    setCategory(expense.category);
    setPayerId(expense.payer_member_id);
    setOccurredDate(expense.occurred_at.slice(0, 10));
    setNote(expense.note ?? '');
    setSplitMode(expense.split_mode);
    setParticipantIds(expense.splits.map((s) => s.member_id));
    const initVals: Record<string, string> = {};
    for (const s of expense.splits) {
      if (expense.split_mode === 'EXACT') {
        initVals[s.member_id] = formatMinorForInput(s.amount_minor, expense.currency);
      } else if (s.input_value) {
        initVals[s.member_id] = s.input_value;
      }
    }
    setSplitValues(initVals);
    setFormError(null);
    setExpenseSheetOpen(true);
  };

  const parsedTotalMinor = parseMajorToMinor(amountStr, currency) ?? 0;

  const liveSplit = useMemo(
    () => previewSplits(parsedTotalMinor, splitMode, participantIds, splitValues, currency),
    [parsedTotalMinor, splitMode, participantIds, splitValues, currency],
  );

  const toggleParticipant = (memberId: string) => {
    setParticipantIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  };

  const initializeSplitMode = (nextMode: SplitMode) => {
    setSplitMode(nextMode);
    if (nextMode === 'PERCENTAGE' && participantIds.length > 0) {
      const even = (100 / participantIds.length).toFixed(2);
      const vals: Record<string, string> = {};
      let acc = 0;
      participantIds.forEach((id, idx) => {
        if (idx === participantIds.length - 1) {
          vals[id] = Math.max(0, 100 - acc).toFixed(2);
        } else {
          vals[id] = even;
          acc += Number(even);
        }
      });
      setSplitValues(vals);
    } else if (nextMode === 'SHARES') {
      const vals: Record<string, string> = {};
      participantIds.forEach((id) => {
        vals[id] = '1';
      });
      setSplitValues(vals);
    } else if (nextMode === 'EXACT' && parsedTotalMinor > 0) {
      const eq = previewSplits(parsedTotalMinor, 'EQUAL', participantIds, {}, currency);
      const vals: Record<string, string> = {};
      for (const [id, minor] of Object.entries(eq.resolved)) {
        vals[id] = formatMinorForInput(minor, currency);
      }
      setSplitValues(vals);
    }
  };

  const saveExpense = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHouseholdId || !liveSplit.valid) return;
    setFormError(null);
    setSubmitting(true);
    try {
      const splitPayload =
        splitMode === 'EQUAL'
          ? { mode: 'EQUAL', member_ids: participantIds }
          : splitMode === 'EXACT'
            ? {
                mode: 'EXACT',
                allocations: participantIds.map((id) => ({
                  member_id: id,
                  amount_minor: parseMajorToMinor(splitValues[id] ?? '0', currency) ?? 0,
                })),
              }
            : splitMode === 'PERCENTAGE'
              ? {
                  mode: 'PERCENTAGE',
                  allocations: participantIds.map((id) => ({
                    member_id: id,
                    percentage: Number(splitValues[id] ?? '0'),
                  })),
                }
              : {
                  mode: 'SHARES',
                  allocations: participantIds.map((id) => ({
                    member_id: id,
                    shares: Number(splitValues[id] ?? '1'),
                  })),
                };

      const occurredIso = new Date(`${occurredDate}T12:00:00Z`).toISOString();
      const baseBody = {
        description: description.trim(),
        amount_minor: parsedTotalMinor,
        currency,
        payer_member_id: payerId,
        category,
        occurred_at: occurredIso,
        note: note.trim() || null,
        split: splitPayload,
      };

      if (editingExpense) {
        await apiFetch<ExpenseDto>(`/expenses/${editingExpense.id}`, {
          method: 'PATCH',
          idempotent: true,
          body: { ...baseBody, expected_version: editingExpense.version },
        });
        toast('Expense updated · balances recalculated');
      } else {
        await apiFetch<ExpenseDto>(`/households/${activeHouseholdId}/expenses`, {
          method: 'POST',
          idempotent: true,
          body: baseBody,
        });
        toast(`Logged ${formatMoney(parsedTotalMinor, currency)} expense`);
      }
      setExpenseSheetOpen(false);
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      setFormError(err instanceof ApiProblemError ? err.message : 'Unable to save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const voidExpense = async (expense: ExpenseDto) => {
    setBusyId(expense.id);
    try {
      await apiFetch<ExpenseDto>(`/expenses/${expense.id}`, {
        method: 'DELETE',
        idempotent: true,
      });
      toast(`Voided “${expense.description}”`);
      setDetailExpense(null);
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to void expense', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openSettleModal = (payerMemberId: string, receiverMemberId: string, maxMinor: number) => {
    setSettleTarget({ payerId: payerMemberId, receiverId: receiverMemberId, maxMinor });
    setSettleAmountStr(formatMinorForInput(maxMinor, currency));
    setSettleNote('');
    setFormError(null);
  };

  const submitSettlement = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeHouseholdId || !settleTarget) return;
    const minor = parseMajorToMinor(settleAmountStr, currency);
    if (!minor || minor <= 0) {
      setFormError('Enter a valid positive settlement amount.');
      return;
    }
    if (minor > settleTarget.maxMinor) {
      setFormError(
        `Amount cannot exceed the current suggested transfer of ${formatMoney(settleTarget.maxMinor, currency)}.`,
      );
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await apiFetch<SettlementDto>(`/households/${activeHouseholdId}/settlements`, {
        method: 'POST',
        idempotent: true,
        body: {
          payer_member_id: settleTarget.payerId,
          receiver_member_id: settleTarget.receiverId,
          amount_minor: minor,
          currency,
          settled_at: new Date().toISOString(),
          note: settleNote.trim() || null,
        },
      });
      toast(`Recorded ${formatMoney(minor, currency)} settlement`);
      await Promise.all([loadData(true), refreshHouseholdData()]);
      setSettleTarget(null);
    } catch (err) {
      if (err instanceof ApiProblemError && err.code === 'SETTLEMENT_EXCEEDS_SUGGESTION') {
        await Promise.all([loadData(true), refreshHouseholdData()]);
        setFormError('Balances changed — we refreshed the suggestions. Review and try again.');
      } else {
        setFormError(err instanceof ApiProblemError ? err.message : 'Unable to record settlement');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const voidSettlement = async (settlement: SettlementDto) => {
    setBusyId(settlement.id);
    try {
      await apiFetch<SettlementDto>(`/settlements/${settlement.id}/void`, {
        method: 'POST',
        idempotent: true,
      });
      toast('Settlement voided');
      await Promise.all([loadData(true), refreshHouseholdData()]);
    } catch (err) {
      toast(err instanceof ApiProblemError ? err.message : 'Unable to void settlement', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const myNet = balances?.my_net_minor ?? 0;
  const activeFeedTotal = expenses
    .filter((e) => e.status === 'ACTIVE')
    .reduce((acc, e) => acc + e.amount_minor, 0);

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em]">Expenses &amp; Balances</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              Shared household spending · exact minor-unit splits · deterministic settlements
            </p>
          </div>
          <button
            type="button"
            onClick={openNewExpense}
            className="tt-btn-primary min-h-10 px-4 text-xs"
          >
            <Plus className="h-3.5 w-3.5" /> Add expense
          </button>
        </div>

        {/* Compact Net Balance Strip */}
        <section className="tt-card flex flex-wrap items-center justify-between gap-4 p-4 sm:px-5">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                myNet > 0
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : myNet < 0
                    ? 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
              }`}
            >
              {myNet === 0 ? <CheckCircle2 className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}
            </span>
            <div>
              <p className="text-xs text-[var(--ink-muted)]">Your net household balance</p>
              <p
                className={`tabular-nums text-lg font-semibold tracking-[-0.02em] ${
                  myNet > 0
                    ? 'text-[var(--accent-ink)]'
                    : myNet < 0
                      ? 'text-[var(--warn-ink)]'
                      : 'text-[var(--ink-primary)]'
                }`}
              >
                {myNet > 0
                  ? `Owed ${formatMoney(myNet, currency)}`
                  : myNet < 0
                    ? `You owe ${formatMoney(Math.abs(myNet), currency)}`
                    : 'All settled up'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-[11px] text-[var(--ink-muted)]">Shown active total</p>
              <p className="tabular-nums text-sm font-semibold">
                {formatMoney(activeFeedTotal, currency)}
              </p>
            </div>
            {myNet !== 0 && tab !== 'balances' && (
              <button
                type="button"
                onClick={() => setTab('balances')}
                className="tt-btn-secondary min-h-9 px-3 text-xs"
              >
                Settle up
              </button>
            )}
          </div>
        </section>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'feed', label: 'Expenses', icon: Receipt },
              { id: 'balances', label: 'Balances', icon: Scale },
              { id: 'settlements', label: 'Settlements', icon: History },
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
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <CardSkeleton lines={4} />
        ) : tab === 'feed' ? (
          <div className="space-y-4">
            {/* Category Filter Chips + Voided Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('ALL')}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium ${
                    categoryFilter === 'ALL'
                      ? 'bg-[var(--ink-primary)] text-[var(--bg-surface)]'
                      : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                  }`}
                >
                  All
                </button>
                {EXPENSE_CATEGORY_LIST.map((cat) => {
                  const meta = EXPENSE_CATEGORY_META[cat]!;
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium ${
                        active
                          ? 'bg-[var(--ink-primary)] text-[var(--bg-surface)]'
                          : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {meta.shortLabel}
                    </button>
                  );
                })}
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--ink-secondary)]">
                <input
                  type="checkbox"
                  checked={includeVoided}
                  onChange={(e) => setIncludeVoided(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Show voided
              </label>
            </div>

            {expenses.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <Receipt className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No expenses match these filters</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Log shared groceries, utilities, or rent to keep balances effortless.
                </p>
                <button
                  type="button"
                  onClick={openNewExpense}
                  className="tt-btn-primary mt-4 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Log expense
                </button>
              </div>
            ) : (
              <div className="tt-card divide-y divide-[var(--border-hairline)] overflow-hidden">
                {expenses.map((expense) => {
                  const meta =
                    EXPENSE_CATEGORY_META[expense.category] ?? EXPENSE_CATEGORY_META.OTHER!;
                  const mySplit =
                    expense.splits.find((s) => s.member_id === myMemberId)?.amount_minor ?? 0;
                  const payerName = memberNameById(expense.payer_member_id);
                  const isVoided = expense.status === 'VOIDED';
                  return (
                    <button
                      key={expense.id}
                      type="button"
                      onClick={() => setDetailExpense(expense)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[var(--bg-canvas)] ${
                        isVoided ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold"
                          style={{ backgroundColor: meta.tint, color: meta.color }}
                        >
                          {meta.shortLabel.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`truncate text-sm font-medium text-[var(--ink-primary)] ${
                                isVoided ? 'line-through' : ''
                              }`}
                            >
                              {expense.description}
                            </span>
                            {isVoided && (
                              <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                                Voided
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                            Paid by {payerName} · {meta.shortLabel} ·{' '}
                            {formatTimestamp(expense.occurred_at, tz)}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={`tabular-nums text-sm font-semibold text-[var(--ink-primary)] ${
                            isVoided ? 'line-through' : ''
                          }`}
                        >
                          {formatMoney(expense.amount_minor, expense.currency)}
                        </p>
                        {!isVoided && (
                          <p className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                            Your share: {formatMoney(mySplit, expense.currency)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : tab === 'balances' ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Recommended Transfers */}
            <section className="tt-card space-y-4 p-5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Recommended transfers
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Minimal transfers to bring every household member to zero
                </p>
              </div>

              {!suggestions || suggestions.suggestions.length === 0 ? (
                <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-hairline)] py-8 text-center">
                  <CheckCircle2 className="h-6 w-6 text-[var(--accent)]" />
                  <p className="mt-2 text-sm font-medium">Everyone is settled up</p>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                    All household member net balances are $0.00.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {suggestions.suggestions.map((s) => {
                    const canRecord =
                      isOwner ||
                      s.payer_member_id === myMemberId ||
                      s.receiver_member_id === myMemberId;
                    return (
                      <li
                        key={`${s.payer_member_id}-${s.receiver_member_id}`}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-[var(--ink-primary)]">
                            {s.payer_display_name}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                          <span className="font-semibold text-[var(--ink-primary)]">
                            {s.receiver_display_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="tabular-nums text-sm font-semibold text-[var(--ink-primary)]">
                            {formatMoney(s.amount_minor, currency)}
                          </span>
                          {canRecord && (
                            <button
                              type="button"
                              onClick={() =>
                                openSettleModal(
                                  s.payer_member_id,
                                  s.receiver_member_id,
                                  s.amount_minor,
                                )
                              }
                              className="tt-btn-primary min-h-9 px-3.5 text-xs"
                            >
                              Settle
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Member Net Balances */}
            <section className="tt-card space-y-4 p-5">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink-primary)]">
                  Member net positions
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Paid − allocated share + settlements paid − settlements received
                </p>
              </div>
              <ul className="divide-y divide-[var(--border-hairline)]">
                {(balances?.member_nets ?? []).map((m) => (
                  <li
                    key={m.member_id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-center gap-2.5">
                      <MemberAvatar
                        name={m.display_name}
                        seed={m.member_id}
                        avatarUrl={memberAvatarById(m.member_id)}
                        size="sm"
                      />
                      <div>
                        <p className="text-sm font-medium text-[var(--ink-primary)]">
                          {m.display_name}
                          {m.status !== 'ACTIVE' && (
                            <span className="ml-1.5 text-[10px] uppercase text-[var(--ink-muted)]">
                              ({m.status})
                            </span>
                          )}
                        </p>
                        <p className="tabular-nums text-[11px] text-[var(--ink-muted)]">
                          Paid {formatMoney(m.paid_minor, currency)} · Share{' '}
                          {formatMoney(m.allocated_minor, currency)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p
                        className={`tabular-nums text-sm font-semibold ${
                          m.net_minor > 0
                            ? 'text-[var(--accent-ink)]'
                            : m.net_minor < 0
                              ? 'text-[var(--warn-ink)]'
                              : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {formatSignedMoney(m.net_minor, currency)}
                      </p>
                      <p className="text-[10px] text-[var(--ink-muted)]">
                        {m.net_minor > 0 ? 'is owed' : m.net_minor < 0 ? 'owes' : 'settled'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : (
          <div className="space-y-3">
            {settlements.length === 0 ? (
              <div className="tt-card flex flex-col items-center py-12 text-center">
                <History className="h-6 w-6 text-[var(--ink-muted)]" />
                <p className="mt-2.5 text-sm font-medium">No recorded settlements yet</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Record a transfer from Balances &amp; Settle to see immutable settlement history
                  here.
                </p>
              </div>
            ) : (
              <div className="tt-card divide-y divide-[var(--border-hairline)] overflow-hidden">
                {settlements.map((s) => {
                  const isVoided = s.status === 'VOIDED';
                  const canVoid = !isVoided && (isOwner || s.created_by_member_id === myMemberId);
                  return (
                    <div
                      key={s.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 ${
                        isVoided ? 'opacity-60' : ''
                      }`}
                    >
                      <div>
                        <p className={`text-sm font-medium ${isVoided ? 'line-through' : ''}`}>
                          {memberNameById(s.payer_member_id)} paid{' '}
                          {memberNameById(s.receiver_member_id)}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                          {formatTimestamp(s.settled_at, tz)}
                          {s.note ? ` · ${s.note}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`tabular-nums text-sm font-semibold ${
                            isVoided
                              ? 'line-through text-[var(--ink-muted)]'
                              : 'text-[var(--accent-ink)]'
                          }`}
                        >
                          {formatMoney(s.amount_minor, s.currency)}
                        </span>
                        {isVoided ? (
                          <span className="rounded-full bg-[var(--warn-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-ink)]">
                            Voided
                          </span>
                        ) : canVoid ? (
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => void voidSettlement(s)}
                            className="tt-btn-danger min-h-8 px-2.5 text-xs"
                          >
                            Void
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* S14 Expense Detail Sheet */}
      <Sheet
        open={detailExpense !== null}
        onClose={() => setDetailExpense(null)}
        title={detailExpense?.description ?? 'Expense'}
        subtitle={
          detailExpense
            ? `${EXPENSE_CATEGORY_META[detailExpense.category]?.label ?? detailExpense.category} · ${formatTimestamp(detailExpense.occurred_at, tz)}`
            : undefined
        }
      >
        {detailExpense && (
          <div className="space-y-5">
            <div className="rounded-2xl bg-[var(--bg-canvas)] p-4 text-center">
              <p className="text-xs text-[var(--ink-muted)]">
                Paid by {memberNameById(detailExpense.payer_member_id)}
              </p>
              <p
                className={`tabular-nums mt-1 text-3xl font-semibold tracking-[-0.03em] ${
                  detailExpense.status === 'VOIDED' ? 'line-through text-[var(--ink-muted)]' : ''
                }`}
              >
                {formatMoney(detailExpense.amount_minor, detailExpense.currency)}
              </p>
              {detailExpense.status === 'VOIDED' && (
                <span className="mt-2 inline-block rounded-full bg-[var(--warn-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--warn-ink)]">
                  Voided · Excluded from active balances
                </span>
              )}
              {detailExpense.note && (
                <p className="mt-2 text-xs text-[var(--ink-secondary)]">“{detailExpense.note}”</p>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Exact split ({detailExpense.split_mode.toLowerCase()})
              </h3>
              <ul className="divide-y divide-[var(--border-hairline)] rounded-2xl border border-[var(--border-hairline)] px-4">
                {detailExpense.splits.map((s) => (
                  <li
                    key={s.member_id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <span className="text-[var(--ink-primary)]">{memberNameById(s.member_id)}</span>
                    <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                      {formatMoney(s.amount_minor, detailExpense.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {detailExpense.status === 'ACTIVE' &&
              (isOwner || detailExpense.created_by_member_id === myMemberId) && (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => openEditExpense(detailExpense)}
                    className="tt-btn-secondary flex-1"
                  >
                    <Edit3 className="h-4 w-4" /> Edit
                  </button>
                  <button
                    type="button"
                    disabled={busyId === detailExpense.id}
                    onClick={() => void voidExpense(detailExpense)}
                    className="tt-btn-danger flex-1"
                  >
                    <Ban className="h-4 w-4" /> Void expense
                  </button>
                </div>
              )}
          </div>
        )}
      </Sheet>

      {/* S13 Add / Edit Expense Sheet */}
      <Sheet
        open={expenseSheetOpen}
        onClose={() => setExpenseSheetOpen(false)}
        title={editingExpense ? 'Edit shared expense' : 'Add shared expense'}
        subtitle={`Resolved in exact integer minor units (${currency})`}
      >
        <form onSubmit={saveExpense} className="space-y-4">
          {formError && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]">
              {formError}
            </div>
          )}

          {/* Primary Amount Field */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center">
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
              Total amount ({currency})
            </label>
            <input
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              className="tabular-nums mt-1 w-full bg-transparent text-center text-3xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Description
            </label>
            <input
              required
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Trader Joe’s weekly groceries"
              className="tt-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Paid by
              </label>
              <select
                value={payerId}
                onChange={(e) => setPayerId(e.target.value)}
                className="tt-input"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.user.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                Date
              </label>
              <input
                type="date"
                required
                value={occurredDate}
                onChange={(e) => setOccurredDate(e.target.value)}
                className="tt-input"
              />
            </div>
          </div>

          {/* Category Picker */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Category
            </label>
            <div className="flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORY_LIST.map((cat) => {
                const meta = EXPENSE_CATEGORY_META[cat]!;
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'bg-[var(--ink-primary)] text-[var(--bg-surface)]'
                        : 'border border-[var(--border-hairline)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Participants */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Split between
            </label>
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => {
                const selected = participantIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleParticipant(m.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] ring-1 ring-[var(--accent)]'
                        : 'border border-[var(--border-hairline)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {m.user.display_name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Split Mode Selector */}
          <div className="space-y-3">
            <label className="block text-xs font-medium text-[var(--ink-secondary)]">
              Split mode
            </label>
            <div className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
              {(['EQUAL', 'EXACT', 'PERCENTAGE', 'SHARES'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => initializeSplitMode(m)}
                  className={`min-h-9 rounded-lg text-[11px] font-semibold transition ${
                    splitMode === m
                      ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  {m === 'PERCENTAGE' ? '%' : m.charAt(0) + m.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            {/* Live Per-Member Split Breakdown */}
            <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              {participantIds.map((id) => (
                <div key={id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[var(--ink-primary)]">
                    {memberNameById(id)}
                  </span>
                  <div className="flex items-center gap-2">
                    {splitMode !== 'EQUAL' && (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={splitValues[id] ?? ''}
                        onChange={(e) =>
                          setSplitValues((prev) => ({ ...prev, [id]: e.target.value }))
                        }
                        placeholder={
                          splitMode === 'EXACT' ? '0.00' : splitMode === 'PERCENTAGE' ? '0' : '1'
                        }
                        className="tabular-nums w-20 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-right text-xs outline-none focus:border-[var(--accent)]"
                      />
                    )}
                    <span className="tabular-nums min-w-[68px] text-right font-semibold text-[var(--ink-primary)]">
                      {liveSplit.resolved[id] !== undefined
                        ? formatMoney(liveSplit.resolved[id], currency)
                        : '—'}
                    </span>
                  </div>
                </div>
              ))}
              {!liveSplit.valid && liveSplit.message && (
                <p className="pt-1 text-[11px] font-medium text-[var(--warn-ink)]">
                  {liveSplit.message}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Note (optional)
            </label>
            <input
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Receipt memo or split details"
              className="tt-input"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !liveSplit.valid || !description.trim()}
            className="tt-btn-primary w-full"
          >
            {submitting ? 'Saving…' : editingExpense ? 'Update expense' : 'Save expense'}
          </button>
        </form>
      </Sheet>

      {/* S15 Record Settlement Sheet */}
      <Sheet
        open={settleTarget !== null}
        onClose={() => setSettleTarget(null)}
        title="Record settlement"
        subtitle={
          settleTarget
            ? `${memberNameById(settleTarget.payerId)} → ${memberNameById(settleTarget.receiverId)} · max ${formatMoney(settleTarget.maxMinor, currency)}`
            : undefined
        }
      >
        <form onSubmit={submitSettlement} className="space-y-4">
          {formError && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]">
              {formError}
            </div>
          )}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center">
            <label className="block text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
              Transfer amount ({currency})
            </label>
            <input
              type="text"
              inputMode="decimal"
              required
              autoFocus
              value={settleAmountStr}
              onChange={(e) => setSettleAmountStr(e.target.value)}
              className="tabular-nums mt-1 w-full bg-transparent text-center text-3xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)] outline-none"
            />
            {settleTarget && (
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                Partial payments allowed up to {formatMoney(settleTarget.maxMinor, currency)}
              </p>
            )}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
              Note (optional)
            </label>
            <input
              maxLength={500}
              value={settleNote}
              onChange={(e) => setSettleNote(e.target.value)}
              placeholder="e.g. Sent via bank transfer"
              className="tt-input"
            />
          </div>
          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Recording…' : 'Confirm settlement'}
          </button>
        </form>
      </Sheet>
    </AppShell>
  );
}

export default function ExpensesPage() {
  return (
    <Suspense fallback={null}>
      <ExpensesContent />
    </Suspense>
  );
}
