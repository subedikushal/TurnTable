import { type NextRequest, NextResponse } from 'next/server';
import {
  fetchOidcDiscovery,
  generatePkcePair,
  getServerAuthConfig,
  PKCE_STATE_COOKIE,
  PKCE_VERIFIER_COOKIE,
  RETURN_TO_COOKIE,
  sanitizeReturnTo,
} from '@/lib/server-auth';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const config = getServerAuthConfig();
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get('next'));

  if (!config.oidcIssuerUrl) {
    return NextResponse.redirect(new URL('/login?error=oidc_not_configured', request.url));
  }

  try {
    const discovery = await fetchOidcDiscovery(config.oidcIssuerUrl);
    const { verifier, challenge, state } = generatePkcePair();
    const authUrl = new URL(discovery.authorization_endpoint);
    authUrl.search = new URLSearchParams({
      client_id: config.oidcClientId,
      redirect_uri: config.oidcRedirectUri,
      response_type: 'code',
      scope: 'openid profile email',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();

    const response = NextResponse.redirect(authUrl);
    const secure = config.appEnv === 'production' || config.appEnv === 'staging';
    response.cookies.set(PKCE_VERIFIER_COOKIE, verifier, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 600,
    });
    response.cookies.set(PKCE_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 600,
    });
    response.cookies.set(RETURN_TO_COOKIE, returnTo, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 600,
    });
    return response;
  } catch {
    return NextResponse.redirect(new URL('/login?error=oidc_discovery_failed', request.url));
  }
}
