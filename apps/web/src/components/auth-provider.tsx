'use client';

import { ClerkProvider, useClerk } from '@clerk/nextjs';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';

interface AuthActionsContextValue {
  clerkEnabled: boolean;
  signOutAll: () => Promise<void>;
  openSecuritySettings: () => void;
}

const AuthActionsContext = createContext<AuthActionsContextValue>({
  clerkEnabled: false,
  signOutAll: async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
  },
  openSecuritySettings: () => undefined,
});

function ClerkAuthActionsBridge({ children }: { children: ReactNode }) {
  const clerk = useClerk();

  const signOutAll = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    try {
      await clerk.signOut({ redirectUrl: '/login' });
    } catch {
      window.location.href = '/login';
    }
  }, [clerk]);

  const openSecuritySettings = useCallback(() => {
    clerk.openUserProfile();
  }, [clerk]);

  const value = useMemo<AuthActionsContextValue>(
    () => ({ clerkEnabled: true, signOutAll, openSecuritySettings }),
    [signOutAll, openSecuritySettings],
  );

  return <AuthActionsContext.Provider value={value}>{children}</AuthActionsContext.Provider>;
}

export function AuthProvider({
  clerkPublishableKey,
  children,
}: {
  clerkPublishableKey?: string;
  children: ReactNode;
}) {
  const fallbackValue = useMemo<AuthActionsContextValue>(
    () => ({
      clerkEnabled: false,
      signOutAll: async () => {
        await fetch('/api/auth/logout', { method: 'POST' });
        window.location.href = '/login';
      },
      openSecuritySettings: () => undefined,
    }),
    [],
  );

  if (!clerkPublishableKey) {
    return (
      <AuthActionsContext.Provider value={fallbackValue}>{children}</AuthActionsContext.Provider>
    );
  }

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      signInUrl="/login"
      signUpUrl="/signup"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
    >
      <ClerkAuthActionsBridge>{children}</ClerkAuthActionsBridge>
    </ClerkProvider>
  );
}

export function useAuthActions(): AuthActionsContextValue {
  return useContext(AuthActionsContext);
}
