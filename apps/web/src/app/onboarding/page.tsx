'use client';

import { ArrowRight, Home, Ticket } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useHousehold } from '@/components/household-context';
import { BrandMark } from '@/components/ui/avatar';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ApiProblemError, type HouseholdDto, type MemberDto } from '@/lib/api';

const COMMON_TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
];

const COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

export default function OnboardingPage() {
  const router = useRouter();
  const { refreshAll, selectHousehold } = useHousehold();
  const { toast } = useToast();
  const [mode, setMode] = useState<'create' | 'join'>('create');

  const detectedTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : 'America/New_York';
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(
    COMMON_TIMEZONES.includes(detectedTz) ? detectedTz : 'America/New_York',
  );
  const [currency, setCurrency] = useState('USD');
  const [inviteToken, setInviteToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await apiFetch<HouseholdDto>('/households', {
        method: 'POST',
        idempotent: true,
        body: { name: name.trim(), timezone, currency },
      });
      await refreshAll();
      selectHousehold(created.id);
      toast(`Created ${created.name}`);
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiProblemError ? err.message : 'Unable to create household');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleaned = inviteToken.trim().split('/').pop() ?? '';
    if (cleaned.length < 32) {
      setError('Paste a valid invitation token or invite link.');
      return;
    }
    setSubmitting(true);
    try {
      const joined = await apiFetch<MemberDto>(
        `/invitations/${encodeURIComponent(cleaned)}/accept`,
        {
          method: 'POST',
          idempotent: true,
        },
      );
      await refreshAll();
      selectHousehold(joined.household_id);
      toast('Joined household');
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiProblemError ? err.message : 'Invitation is invalid or expired');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <BrandMark size={44} />
          <h1 className="mt-4 text-xl font-semibold tracking-[-0.02em]">Set up your household</h1>
          <p className="mt-1 text-sm text-[var(--ink-secondary)]">
            Start a new shared home or join your roommates with an invite.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError(null);
            }}
            className={`flex min-h-10 items-center justify-center gap-2 rounded-xl text-sm font-medium transition ${
              mode === 'create'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Home className="h-4 w-4" /> Create new
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setError(null);
            }}
            className={`flex min-h-10 items-center justify-center gap-2 rounded-xl text-sm font-medium transition ${
              mode === 'join'
                ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-xs'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Ticket className="h-4 w-4" /> Join invite
          </button>
        </div>

        <div className="tt-card p-6">
          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]"
            >
              {error}
            </div>
          )}

          {mode === 'create' ? (
            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                  Household name
                </label>
                <input
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Maple St. Loft"
                  className="tt-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                    Time zone
                  </label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="tt-input"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="tt-input"
                  >
                    {COMMON_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || !name.trim()}
                className="tt-btn-primary mt-2 w-full"
              >
                {submitting ? 'Creating…' : 'Create household'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ink-secondary)]">
                  Invitation link or token
                </label>
                <input
                  required
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste invite token from your roommate"
                  className="tt-input font-mono text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || !inviteToken.trim()}
                className="tt-btn-primary w-full"
              >
                {submitting ? 'Joining…' : 'Accept invitation'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
