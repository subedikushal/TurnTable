import { type NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_TOKEN_COOKIE,
  fetchOidcDiscovery,
  getServerAuthConfig,
  PKCE_STATE_COOKIE,
  PKCE_VERIFIER_COOKIE,
  RETURN_TO_COOKIE,
  sanitizeReturnTo,
} from '@/lib/server-auth';

interface TokenExchangeResponse {
  access_token?: string;
  expires_in?: number;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');
  const error = request.nextUrl.searchParams.get('error');

  if (error || !code || !state) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(error ?? 'invalid_callback')}`, request.url),
    );
  }

  const storedState = request.cookies.get(PKCE_STATE_COOKIE)?.value;
  const verifier = request.cookies.get(PKCE_VERIFIER_COOKIE)?.value;
  const returnTo = sanitizeReturnTo(request.cookies.get(RETURN_TO_COOKIE)?.value);

  if (!storedState || !verifier || storedState !== state || !config.oidcIssuerUrl) {
    return NextResponse.redirect(new URL('/login?error=state_mismatch', request.url));
  }

  try {
    const discovery = await fetchOidcDiscovery(config.oidcIssuerUrl);
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: config.oidcRedirectUri,
      client_id: config.oidcClientId,
    });
    if (config.oidcClientSecret) {
      body.set('client_secret', config.oidcClientSecret);
    }

    const tokenRes = await fetch(discovery.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      cache: 'no-store',
    });
    const tokenJson = (await tokenRes.json()) as TokenExchangeResponse;
    if (!tokenRes.ok || !tokenJson.access_token) {
      return NextResponse.redirect(new URL('/login?error=token_exchange_failed', request.url));
    }

    const secure = config.appEnv === 'production' || config.appEnv === 'staging';
    const response = NextResponse.redirect(new URL(returnTo, request.url));
    response.cookies.set(ACCESS_TOKEN_COOKIE, tokenJson.access_token, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: typeof tokenJson.expires_in === 'number' ? tokenJson.expires_in : 3600,
    });
    response.cookies.delete(PKCE_STATE_COOKIE);
    response.cookies.delete(PKCE_VERIFIER_COOKIE);
    response.cookies.delete(RETURN_TO_COOKIE);
    return response;
  } catch {
    return NextResponse.redirect(new URL('/login?error=callback_error', request.url));
  }
}
