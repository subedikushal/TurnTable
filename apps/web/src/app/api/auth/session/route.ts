import { NextResponse } from 'next/server';
import {
  getAccessTokenFromCookie,
  getServerAuthConfig,
  LOCAL_DEMO_PERSONAS,
} from '@/lib/server-auth';

export async function GET(): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const token = await getAccessTokenFromCookie();
  return NextResponse.json({
    authenticated: Boolean(token),
    auth_mode: config.authMode,
    oidc_configured: Boolean(config.oidcIssuerUrl),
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
