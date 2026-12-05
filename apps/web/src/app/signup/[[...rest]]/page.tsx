'use client';

import { SignUp } from '@clerk/nextjs';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useAuthActions } from '@/components/auth-provider';
import { PENDING_INVITE_KEY } from '@/components/household-context';
import { BrandMark } from '@/components/ui/avatar';

function SignUpContent() {
  const { clerkEnabled } = useAuthActions();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const [storedNext, setStoredNext] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (rawNext && rawNext.startsWith('/invite/')) {
        sessionStorage.setItem(PENDING_INVITE_KEY, rawNext);
        setStoredNext(rawNext);
      } else {
        const pending = sessionStorage.getItem(PENDING_INVITE_KEY);
        if (pending && pending.startsWith('/invite/')) {
          setStoredNext(pending);
        }
      }
    } catch {
      // ignore
    }
  }, [rawNext]);

  const effectiveNext = rawNext && rawNext.startsWith('/') ? rawNext : storedNext;
  const safeNext = effectiveNext ?? '/';
  const signInHref = effectiveNext ? `/login?next=${encodeURIComponent(effectiveNext)}` : '/login';

  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-[420px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <BrandMark size={48} />
          <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
            Create your account
          </h1>
          <p className="mt-1.5 max-w-xs text-sm text-[var(--ink-secondary)]">
            Sign up with Google or Email to coordinate chores and shared expenses.
          </p>
        </div>

        {clerkEnabled ? (
          <div className="flex justify-center">
            <SignUp
              routing="path"
              path="/signup"
              signInUrl={signInHref}
              fallbackRedirectUrl={safeNext}
              {...(effectiveNext ? { forceRedirectUrl: effectiveNext } : {})}
              appearance={{
                variables: {
                  colorPrimary: '#176B4B',
                  colorBackground: '#FFFFFF',
                  colorForeground: '#141413',
                  colorMutedForeground: '#57554F',
                  borderRadius: '12px',
                },
                elements: {
                  rootBox: 'w-full',
                  cardBox: 'w-full shadow-none',
                  card: 'w-full border border-[#E7E5DF] rounded-[18px] shadow-none p-6',
                  formButtonPrimary:
                    'min-h-[44px] rounded-xl bg-[#176B4B] hover:bg-[#12563C] text-sm font-semibold shadow-none',
                },
              }}
            />
          </div>
        ) : (
          <div className="tt-card space-y-3 p-6 text-center">
            <p className="text-sm text-[var(--ink-secondary)]">
              Self-registration is managed by the configured OIDC provider.
            </p>
            <Link href={signInHref} className="tt-btn-primary w-full">
              Go to sign in
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}

export default function SignUpPage() {
  return (
    <Suspense fallback={null}>
      <SignUpContent />
    </Suspense>
  );
}
