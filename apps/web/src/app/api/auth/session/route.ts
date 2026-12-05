import { NextResponse } from 'next/server';
import {
  clearAccessTokenCookie,
  getEffectiveAccessToken,
  getServerAuthConfig,
  LOCAL_DEMO_PERSONAS,
} from '@/lib/server-auth';

export async function GET(): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const effective = await getEffectiveAccessToken();

  let authenticated = false;
  let shouldDeleteCookie = effective.staleCookiePresent;
  let authError: string | null = null;

  if (effective.token) {
    try {
      const check = await fetch(new URL('/v1/me', config.apiBaseUrl), {
        headers: { authorization: `Bearer ${effective.token}` },
        cache: 'no-store',
      });
      if (check.ok) {
        authenticated = true;
      } else if (check.status === 401) {
        if (effective.provider === 'cookie') {
          shouldDeleteCookie = true;
        } else if (effective.provider === 'clerk') {
          authError = 'api_token_rejected';
        }
      }
    } catch {
      authError = 'api_unavailable';
    }
  }

  const response = NextResponse.json({
    authenticated,
    auth_provider: authenticated ? effective.provider : null,
    auth_error: authError,
    auth_mode: config.authMode,
    clerk_enabled: config.clerkEnabled,
    oidc_configured: Boolean(config.oidcIssuerUrl) && !config.clerkEnabled,
    dev_login_enabled: config.devLoginEnabled,
    personas: config.devLoginEnabled
      ? LOCAL_DEMO_PERSONAS.map((p) => ({
          key: p.key,
          display_name: p.displayName,
          email: p.email,
          role_hint: p.roleHint,
        }))
      : [],
  });

  if (shouldDeleteCookie) {
    clearAccessTokenCookie(response, config);
  }
  return response;
}
