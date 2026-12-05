'use client';

import { SignIn } from '@clerk/nextjs';
import { ArrowRight, ChevronDown, KeyRound, ShieldCheck, Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useAuthActions } from '@/components/auth-provider';
import { PENDING_INVITE_KEY, useHousehold } from '@/components/household-context';
import { BrandMark, MemberAvatar } from '@/components/ui/avatar';

interface SessionInfo {
  authenticated: boolean;
  auth_error?: string | null;
  auth_mode: 'oidc' | 'development';
  clerk_enabled: boolean;
  oidc_configured: boolean;
  dev_login_enabled: boolean;
  personas: Array<{
    key: string;
    display_name: string;
    email: string;
    role_hint: string;
  }>;
}

const CLERK_APPEARANCE = {
  variables: {
    colorPrimary: '#176B4B',
    colorBackground: '#FFFFFF',
    colorForeground: '#141413',
    colorMutedForeground: '#57554F',
    colorNeutral: '#141413',
    borderRadius: '12px',
  },
  elements: {
    rootBox: 'w-full',
    cardBox: 'w-full shadow-none',
    card: 'w-full border border-[#E7E5DF] rounded-[18px] shadow-none p-6',
    headerTitle: 'text-base font-semibold tracking-tight',
    headerSubtitle: 'text-xs text-[#57554F]',
    socialButtonsBlockButton:
      'min-h-[44px] rounded-xl border border-[#E7E5DF] hover:bg-[#F8F8F6] font-medium text-sm shadow-none',
    formButtonPrimary:
      'min-h-[44px] rounded-xl bg-[#176B4B] hover:bg-[#12563C] text-sm font-semibold shadow-none',
    formFieldInput: 'min-h-[44px] rounded-xl border-[#E7E5DF] text-sm',
    footer: 'bg-transparent border-t border-[#E7E5DF]',
  },
} as const;

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshAll } = useHousehold();
  const { clerkEnabled, signOutAll } = useAuthActions();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(false);
  const rawNext = searchParams.get('next');
  const [storedInviteNext, setStoredInviteNext] = useState<string | null>(null);
  const nextPath = rawNext && rawNext.startsWith('/') ? rawNext : (storedInviteNext ?? '/');
  const hasExplicitNext = Boolean((rawNext && rawNext.startsWith('/')) || storedInviteNext);
  const authError = searchParams.get('error');

  useEffect(() => {
    try {
      if (rawNext && rawNext.startsWith('/invite/')) {
        sessionStorage.setItem(PENDING_INVITE_KEY, rawNext);
        setStoredInviteNext(rawNext);
      } else if (!rawNext) {
        const pending = sessionStorage.getItem(PENDING_INVITE_KEY);
        if (pending && pending.startsWith('/invite/')) {
          setStoredInviteNext(pending);
        }
      }
    } catch {
      // ignore
    }
  }, [rawNext]);

  useEffect(() => {
    void fetch('/api/auth/session', { cache: 'no-store' })
      .then((r) => r.json() as Promise<SessionInfo>)
      .then((data) => {
        setSession(data);
        if (!data.clerk_enabled) setShowDemo(true);
        if (data.authenticated) {
          router.replace(nextPath.startsWith('/') ? nextPath : '/');
        }
      })
      .catch(() => setErrorMsg('Could not check authentication status.'));
  }, [nextPath, router]);

  const handleDevLogin = async (personaKey: string) => {
    setBusyKey(personaKey);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/dev-login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ persona: personaKey }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { detail?: string };
        throw new Error(err.detail ?? 'Local sign-in failed');
      }
      await refreshAll();
      router.replace(nextPath.startsWith('/') ? nextPath : '/');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center bg-[var(--bg-canvas)] px-4 py-10">
      <div className="w-full max-w-[420px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <BrandMark size={48} />
          <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
            TurnTable
          </h1>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-[var(--ink-secondary)]">
            Whose turn is it, and who owes whom — settled cleanly for shared living.
          </p>
        </div>

        {(authError || errorMsg) && (
          <div
            role="alert"
            className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-center text-xs font-medium text-[var(--warn-ink)]"
          >
            {errorMsg ??
              (authError === 'oidc_discovery_failed'
                ? 'Could not reach the identity provider. Verify Keycloak is running.'
                : 'Sign-in could not be completed. Please try again.')}
          </div>
        )}

        {/* Google & Email Sign-In via Clerk */}
        {clerkEnabled && !session ? (
          <div className="tt-card flex min-h-[260px] items-center justify-center p-6">
            <p className="text-xs text-[var(--ink-muted)]">Checking session…</p>
          </div>
        ) : clerkEnabled && session?.auth_error === 'api_token_rejected' ? (
          <div className="tt-card space-y-4 p-6 text-center">
            <p className="text-sm font-medium text-[var(--ink-primary)]">
              Your previous sign-in session needs to be refreshed.
            </p>
            <p className="text-xs text-[var(--ink-secondary)]">
              Sign out once to clear stale credentials, then sign back in with Google or Email.
            </p>
            <button
              type="button"
              onClick={() => void signOutAll()}
              className="tt-btn-primary w-full"
            >
              Reset session &amp; sign in
            </button>
          </div>
        ) : (
          clerkEnabled && (
            <div className="flex justify-center">
              <SignIn
                routing="path"
                path="/login"
                signUpUrl={
                  nextPath && nextPath !== '/' && nextPath.startsWith('/')
                    ? `/signup?next=${encodeURIComponent(nextPath)}`
                    : '/signup'
                }
                fallbackRedirectUrl={nextPath.startsWith('/') ? nextPath : '/'}
                {...(hasExplicitNext && nextPath.startsWith('/')
                  ? { forceRedirectUrl: nextPath }
                  : {})}
                appearance={CLERK_APPEARANCE}
              />
            </div>
          )
        )}

        {/* Standard Keycloak/OIDC SSO or Local Demo Workspace */}
        {(session?.oidc_configured || session?.dev_login_enabled) && (
          <div className="tt-card space-y-4 p-5 shadow-xs">
            {session.oidc_configured && (
              <a
                href={`/api/auth/login?next=${encodeURIComponent(nextPath)}`}
                className="tt-btn-primary w-full"
              >
                <KeyRound className="h-4 w-4" />
                Continue with SSO
                <ArrowRight className="h-4 w-4" />
              </a>
            )}

            {session.dev_login_enabled && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setShowDemo((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {clerkEnabled
                      ? 'Explore seeded demo household (Maple St. Loft)'
                      : 'Sign in as a local household member'}
                  </span>
                  {clerkEnabled && (
                    <ChevronDown className={`h-4 w-4 transition ${showDemo ? 'rotate-180' : ''}`} />
                  )}
                </button>

                {showDemo && (
                  <div className="space-y-2">
                    {session.personas.map((persona) => (
                      <button
                        key={persona.key}
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleDevLogin(persona.key)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-left transition hover:border-[var(--accent)] disabled:opacity-50"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <MemberAvatar name={persona.display_name} seed={persona.key} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--ink-primary)]">
                              {persona.display_name}
                            </p>
                            <p className="truncate text-xs text-[var(--ink-muted)]">
                              {persona.role_hint}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-medium text-[var(--accent-ink)]">
                          {busyKey === persona.key ? 'Signing in…' : 'Enter'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[var(--ink-muted)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          Google &amp; Email OIDC · Installable on iOS &amp; Android
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
