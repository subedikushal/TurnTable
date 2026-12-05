import { createHash, randomBytes } from 'node:crypto';
import { auth } from '@clerk/nextjs/server';
import { SignJWT } from 'jose';
import { cookies } from 'next/headers';

export const ACCESS_TOKEN_COOKIE = 'tt_access_token';
export const PKCE_VERIFIER_COOKIE = 'tt_pkce_verifier';
export const PKCE_STATE_COOKIE = 'tt_pkce_state';
export const RETURN_TO_COOKIE = 'tt_return_to';

export interface ServerAuthConfig {
  appEnv: string;
  authMode: 'oidc' | 'development';
  apiBaseUrl: string;
  oidcIssuerUrl?: string;
  oidcAudience: string;
  oidcClientId: string;
  oidcClientSecret?: string;
  oidcRedirectUri: string;
  devAuthSecret?: string;
  devLoginEnabled: boolean;
  clerkEnabled: boolean;
}

export function getServerAuthConfig(): ServerAuthConfig {
  const appEnv = process.env['APP_ENV'] ?? 'local';
  const authMode = process.env['AUTH_MODE'] === 'development' ? 'development' : 'oidc';
  const apiBaseUrl = (
    process.env['API_BASE_URL'] ??
    process.env['OIDC_SMOKE_API_URL'] ??
    'http://127.0.0.1:3000'
  ).replace(/\/$/, '');
  const devAuthSecret = process.env['DEV_AUTH_SECRET'];
  const clerkEnabled = Boolean(
    process.env['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'] && process.env['CLERK_SECRET_KEY'],
  );
  const devLoginEnabled =
    ['local', 'test', 'preview'].includes(appEnv) &&
    typeof devAuthSecret === 'string' &&
    devAuthSecret.length >= 32 &&
    (authMode === 'development' || appEnv === 'preview');

  return {
    appEnv,
    authMode,
    apiBaseUrl,
    ...(process.env['OIDC_ISSUER_URL'] ? { oidcIssuerUrl: process.env['OIDC_ISSUER_URL'] } : {}),
    oidcAudience: process.env['OIDC_AUDIENCE'] ?? 'urn:turntable:api:local',
    oidcClientId: process.env['OIDC_SMOKE_CLIENT_ID'] ?? 'turntable-web',
    ...(process.env['KEYCLOAK_WEB_CLIENT_SECRET']
      ? { oidcClientSecret: process.env['KEYCLOAK_WEB_CLIENT_SECRET'] }
      : {}),
    oidcRedirectUri:
      process.env['OIDC_SMOKE_REDIRECT_URI'] ?? 'http://localhost:3001/auth/callback',
    ...(devAuthSecret ? { devAuthSecret } : {}),
    devLoginEnabled,
    clerkEnabled,
  };
}

export function clearAccessTokenCookie(
  response: {
    cookies: {
      set: (
        name: string,
        value: string,
        options: {
          httpOnly: boolean;
          sameSite: 'lax';
          secure: boolean;
          path: string;
          maxAge: number;
          expires: Date;
        },
      ) => unknown;
    };
  },
  config: ServerAuthConfig,
): void {
  response.cookies.set(ACCESS_TOKEN_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: !['local', 'test'].includes(config.appEnv),
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });
}

export function isCookieAuthAllowed(config: ServerAuthConfig): boolean {
  return !config.clerkEnabled || config.devLoginEnabled || Boolean(config.oidcIssuerUrl);
}

export async function getAccessTokenFromCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_TOKEN_COOKIE)?.value ?? null;
}

export async function getEffectiveAccessToken(): Promise<{
  token: string | null;
  provider: 'clerk' | 'cookie' | null;
  staleCookiePresent: boolean;
}> {
  const config = getServerAuthConfig();
  const cookieToken = await getAccessTokenFromCookie();
  const cookieAllowed = isCookieAuthAllowed(config);

  if (config.clerkEnabled) {
    try {
      const clerkAuth = await auth();
      if (clerkAuth.userId) {
        const clerkToken = await clerkAuth.getToken();
        if (clerkToken) {
          return {
            token: clerkToken,
            provider: 'clerk',
            staleCookiePresent: Boolean(cookieToken) && !cookieAllowed,
          };
        }
      }
    } catch {
      // Ignore Clerk lookup errors outside middleware context
    }
  }

  if (cookieToken && cookieAllowed) {
    return { token: cookieToken, provider: 'cookie', staleCookiePresent: false };
  }
  return {
    token: null,
    provider: null,
    staleCookiePresent: Boolean(cookieToken) && !cookieAllowed,
  };
}

export function generatePkcePair(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(24).toString('base64url');
  return { verifier, challenge, state };
}

export async function signDevToken(persona: {
  subject: string;
  email: string;
  displayName: string;
}): Promise<string> {
  const config = getServerAuthConfig();
  if (!config.devLoginEnabled || !config.devAuthSecret) {
    throw new Error('Development login is disabled in this environment');
  }
  return new SignJWT({
    email: persona.email,
    name: persona.displayName,
    scope: 'openid profile email',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer('turntable-development')
    .setAudience(config.oidcAudience)
    .setSubject(persona.subject)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(new TextEncoder().encode(config.devAuthSecret));
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
}

export async function fetchOidcDiscovery(issuerUrl: string): Promise<OidcDiscoveryDocument> {
  const discoveryUrl = new URL(
    '.well-known/openid-configuration',
    `${issuerUrl.replace(/\/$/, '')}/`,
  );
  const response = await fetch(discoveryUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`OIDC discovery failed with status ${response.status}`);
  }
  const doc = (await response.json()) as Partial<OidcDiscoveryDocument>;
  if (
    typeof doc.issuer !== 'string' ||
    typeof doc.authorization_endpoint !== 'string' ||
    typeof doc.token_endpoint !== 'string'
  ) {
    throw new Error('OIDC discovery response is missing required endpoints');
  }
  return doc as OidcDiscoveryDocument;
}

export function sanitizeReturnTo(value: string | null | undefined): string {
  if (!value) return '/';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  return '/';
}

export const LOCAL_DEMO_PERSONAS = [
  {
    key: 'maya',
    subject: 'development|fixture-a',
    email: 'maya@turntable.local',
    displayName: 'Maya Lin',
    roleHint: 'Owner · Maple St. Loft',
  },
  {
    key: 'jordan',
    subject: 'development|fixture-b',
    email: 'jordan@turntable.local',
    displayName: 'Jordan Park',
    roleHint: 'Member · Maple St. Loft',
  },
  {
    key: 'sam',
    subject: 'development|fixture-c',
    email: 'sam@turntable.local',
    displayName: 'Sam Rivera',
    roleHint: 'Member · Maple St. Loft',
  },
] as const;
