'use client';

import { ArrowRight, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { PENDING_INVITE_KEY, useHousehold } from '@/components/household-context';
import { BrandMark } from '@/components/ui/avatar';
import { useToast } from '@/components/ui/toast';
import { apiFetch, ApiProblemError, type MemberDto } from '@/lib/api';

function AcceptInviteContent() {
  const params = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { me, loading, refreshAll, selectHousehold } = useHousehold();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  const clerkTicket = searchParams.get('__clerk_ticket');
  const clerkStatus = searchParams.get('__clerk_status');
  const returnPath = `/invite/${encodeURIComponent(params.token)}`;

  // Persist return path across Clerk's /signup/continue and OAuth redirects
  useEffect(() => {
    try {
      sessionStorage.setItem(PENDING_INVITE_KEY, returnPath);
    } catch {
      // ignore
    }
  }, [returnPath]);

  // When a roommate opens the Clerk invitation email link, forward the ticket to SignUp/SignIn
  // so Clerk pre-fills and verifies their email, then returns them right back here to join.
  useEffect(() => {
    if (!clerkTicket) return;
    if (clerkStatus === 'sign_up') {
      router.replace(
        `/signup?__clerk_ticket=${encodeURIComponent(clerkTicket)}&next=${encodeURIComponent(returnPath)}`,
      );
      return;
    }
    if (clerkStatus === 'sign_in') {
      router.replace(
        `/login?__clerk_ticket=${encodeURIComponent(clerkTicket)}&next=${encodeURIComponent(returnPath)}`,
      );
    }
  }, [clerkTicket, clerkStatus, returnPath, router]);

  const accept = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const member = await apiFetch<MemberDto>(
        `/invitations/${encodeURIComponent(params.token)}/accept`,
        { method: 'POST', idempotent: true },
      );
      try {
        sessionStorage.removeItem(PENDING_INVITE_KEY);
      } catch {
        // ignore
      }
      setJoined(true);
      await refreshAll();
      selectHousehold(member.household_id);
      toast('Welcome to the household');
      router.replace('/');
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        router.replace(`/login?next=${encodeURIComponent(returnPath)}`);
        return;
      }
      setError(
        err instanceof ApiProblemError
          ? `${err.message}. If this invitation was sent to a specific email, make sure you are signed in with that same email.`
          : 'This invitation may have expired or already been used.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (clerkTicket && (clerkStatus === 'sign_up' || clerkStatus === 'sign_in')) {
    return (
      <main className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] px-4">
        <div className="tt-card w-full max-w-sm space-y-4 p-6 text-center">
          <div className="flex justify-center">
            <BrandMark size={44} />
          </div>
          <p className="text-sm text-[var(--ink-secondary)]">Preparing your invitation…</p>
        </div>
      </main>
    );
  }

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
              {me && (
                <p className="mt-2 text-xs text-[var(--ink-muted)]">
                  Signed in as <strong>{me.user.email ?? me.user.display_name}</strong>
                </p>
              )}
            </div>
            {error && (
              <div
                role="alert"
                className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]"
              >
                {error}
              </div>
            )}
            {!loading && !me ? (
              <div className="space-y-2">
                <Link
                  href={`/login?next=${encodeURIComponent(returnPath)}`}
                  className="tt-btn-primary w-full"
                >
                  Sign in to join household
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={`/signup?next=${encodeURIComponent(returnPath)}`}
                  className="tt-btn-secondary w-full"
                >
                  Create an account
                </Link>
              </div>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void accept()}
                className="tt-btn-primary w-full"
              >
                {submitting ? 'Accepting…' : 'Join household'}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteContent />
    </Suspense>
  );
}
