'use client';

import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useHousehold } from '@/components/household-context';
import { BrandMark } from '@/components/ui/avatar';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ApiProblemError, type MemberDto } from '@/lib/api';

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { refreshAll, selectHousehold } = useHousehold();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  const accept = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const member = await apiFetch<MemberDto>(
        `/invitations/${encodeURIComponent(params.token)}/accept`,
        { method: 'POST', idempotent: true },
      );
      setJoined(true);
      await refreshAll();
      selectHousehold(member.household_id);
      toast('Welcome to the household');
      router.replace('/');
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        router.replace(`/login?next=${encodeURIComponent(`/invite/${params.token}`)}`);
        return;
      }
      setError(
        err instanceof ApiProblemError
          ? err.message
          : 'This invitation may have expired or already been used.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="tt-card w-full max-w-sm space-y-5 p-6 text-center">
        <div className="flex justify-center">
          <BrandMark size={44} />
        </div>
        {joined ? (
          <div className="space-y-2">
            <CheckCircle2 className="mx-auto h-8 w-8 text-[var(--accent)]" />
            <h1 className="text-lg font-semibold">You’re in!</h1>
            <p className="text-sm text-[var(--ink-secondary)]">Opening your household…</p>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-lg font-semibold tracking-[-0.02em]">Household invitation</h1>
              <p className="mt-1 text-sm text-[var(--ink-secondary)]">
                Accept this single-use invite to join your roommates’ TurnTable household.
              </p>
            </div>
            {error && (
              <div
                role="alert"
                className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]"
              >
                {error}
              </div>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void accept()}
              className="tt-btn-primary w-full"
            >
              {submitting ? 'Accepting…' : 'Join household'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    </main>
  );
}
