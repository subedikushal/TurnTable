import { NextResponse } from 'next/server';
import {
  getEffectiveAccessToken,
  getServerAuthConfig,
  LOCAL_DEMO_PERSONAS,
} from '@/lib/server-auth';

export async function GET(): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const effective = await getEffectiveAccessToken();
  return NextResponse.json({
    authenticated: Boolean(effective.token),
    auth_provider: effective.provider,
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
}
