'use client';

import { ArrowRight, KeyRound, ShieldCheck, Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useHousehold } from '@/components/household-context';
import { BrandMark, MemberAvatar } from '@/components/ui/avatar';

interface SessionInfo {
  authenticated: boolean;
  auth_mode: 'oidc' | 'development';
  oidc_configured: boolean;
  dev_login_enabled: boolean;
  personas: Array<{
    key: string;
    display_name: string;
    email: string;
    role_hint: string;
  }>;
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshAll } = useHousehold();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const nextPath = searchParams.get('next') ?? '/';
  const authError = searchParams.get('error');

  useEffect(() => {
    void fetch('/api/auth/session', { cache: 'no-store' })
      .then((r) => r.json() as Promise<SessionInfo>)
      .then((data) => {
        setSession(data);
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
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center text-center">
          <BrandMark size={48} />
          <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
            TurnTable
          </h1>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-[var(--ink-secondary)]">
            Whose turn is it, and who owes whom — settled cleanly for shared living.
          </p>
        </div>

        <div className="tt-card space-y-5 p-6 shadow-xs">
          {(authError || errorMsg) && (
            <div
              role="alert"
              className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--warn-ink)]"
            >
              {errorMsg ??
                (authError === 'oidc_discovery_failed'
                  ? 'Could not reach the identity provider. Verify Keycloak is running.'
                  : 'Sign-in could not be completed. Please try again.')}
            </div>
          )}

          {session?.oidc_configured && (
            <a
              href={`/api/auth/login?next=${encodeURIComponent(nextPath)}`}
              className="tt-btn-primary w-full"
            >
              <KeyRound className="h-4 w-4" />
              Continue with SSO
              <ArrowRight className="h-4 w-4" />
            </a>
          )}

          {session?.dev_login_enabled && (
            <div className="space-y-3">
              {session.oidc_configured && (
                <div className="relative flex items-center py-1">
                  <div className="flex-1 border-t border-[var(--border-hairline)]" />
                  <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                    Local workspace
                  </span>
                  <div className="flex-1 border-t border-[var(--border-hairline)]" />
                </div>
              )}
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Sign in as a local household member</span>
              </div>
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
            </div>
          )}

          {session && !session.oidc_configured && !session.dev_login_enabled && (
            <p className="text-center text-xs text-[var(--ink-secondary)]">
              No identity provider is configured for this environment.
            </p>
          )}
        </div>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[var(--ink-muted)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          Protected by OIDC · Installable on iOS &amp; Android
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
