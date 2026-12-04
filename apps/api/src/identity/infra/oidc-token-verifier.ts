import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { JSONWebKeySet, JWTVerifyGetKey } from 'jose';
import type { Environment } from '../../config/environment';
import type { AuthPrincipal, OidcTokenVerifier } from '../domain/auth-principal';

const loadJose = () => import('jose');

interface DiscoveryDocument {
  issuer: string;
  jwks_uri: string;
}

interface ClerkUserRecord {
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  image_url?: string | null;
  primary_email_address_id?: string | null;
  email_addresses?: Array<{ id?: string; email_address?: string }>;
}

interface CachedProfile {
  email?: string;
  displayName?: string;
  avatarUrl?: string;
  expiresAt: number;
}

function mapClaims(payload: Record<string, unknown>): AuthPrincipal {
  if (typeof payload['sub'] !== 'string' || payload['sub'].length === 0) {
    throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Token subject is missing' });
  }

  const scope =
    typeof payload['scope'] === 'string' ? payload['scope'].split(' ').filter(Boolean) : [];
  return {
    subject: payload['sub'],
    scopes: scope,
    ...(typeof payload['email'] === 'string' ? { email: payload['email'] } : {}),
    ...(typeof payload['name'] === 'string' ? { displayName: payload['name'] } : {}),
    ...(typeof payload['picture'] === 'string' ? { avatarUrl: payload['picture'] } : {}),
  };
}

@Injectable()
export class RemoteOidcTokenVerifier implements OidcTokenVerifier {
  private keySetPromise?: Promise<JWTVerifyGetKey>;
  private readonly clerkProfileCache = new Map<string, CachedProfile>();

  constructor(@Inject(ConfigService) private readonly config: ConfigService<Environment, true>) {}

  private async getKeySet(): Promise<JWTVerifyGetKey> {
    this.keySetPromise ??= (async () => {
      const issuer = this.config.get('OIDC_ISSUER_URL', { infer: true });
      if (!issuer) throw new Error('OIDC issuer is not configured');
      const discoveryUrl = new URL(
        '.well-known/openid-configuration',
        `${issuer.replace(/\/$/, '')}/`,
      );
      const response = await fetch(discoveryUrl);
      if (!response.ok) throw new Error('OIDC discovery failed');
      const document = (await response.json()) as Partial<DiscoveryDocument & JSONWebKeySet>;
      if (typeof document.jwks_uri !== 'string') throw new Error('OIDC discovery omitted jwks_uri');
      const { createRemoteJWKSet } = await loadJose();
      return createRemoteJWKSet(new URL(document.jwks_uri));
    })();
    return this.keySetPromise;
  }

  private async hydrateClerkProfile(principal: AuthPrincipal): Promise<AuthPrincipal> {
    if (principal.email && principal.displayName && principal.avatarUrl) return principal;
    const clerkSecret = this.config.get('CLERK_SECRET_KEY', { infer: true });
    if (!clerkSecret || !principal.subject.startsWith('user_')) return principal;

    const cached = this.clerkProfileCache.get(principal.subject);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...principal,
        ...(principal.email ? {} : cached.email ? { email: cached.email } : {}),
        ...(principal.displayName
          ? {}
          : cached.displayName
            ? { displayName: cached.displayName }
            : {}),
        ...(principal.avatarUrl ? {} : cached.avatarUrl ? { avatarUrl: cached.avatarUrl } : {}),
      };
    }

    try {
      const response = await fetch(
        `https://api.clerk.com/v1/users/${encodeURIComponent(principal.subject)}`,
        {
          headers: { authorization: `Bearer ${clerkSecret}` },
        },
      );
      if (!response.ok) return principal;
      const user = (await response.json()) as ClerkUserRecord;
      const primaryEmail =
        user.email_addresses?.find((e) => e.id === user.primary_email_address_id)?.email_address ??
        user.email_addresses?.[0]?.email_address;
      const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
      const displayName = fullName || user.username || primaryEmail?.split('@')[0] || undefined;
      const avatarUrl =
        typeof user.image_url === 'string' && user.image_url.startsWith('https://')
          ? user.image_url
          : undefined;

      this.clerkProfileCache.set(principal.subject, {
        ...(primaryEmail ? { email: primaryEmail } : {}),
        ...(displayName ? { displayName } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        expiresAt: Date.now() + 5 * 60 * 1000,
      });

      return {
        ...principal,
        ...(principal.email ? {} : primaryEmail ? { email: primaryEmail } : {}),
        ...(principal.displayName ? {} : displayName ? { displayName } : {}),
        ...(principal.avatarUrl ? {} : avatarUrl ? { avatarUrl } : {}),
      };
    } catch {
      return principal;
    }
  }

  async verify(token: string): Promise<AuthPrincipal> {
    try {
      const issuer = this.config.get('OIDC_ISSUER_URL', { infer: true });
      const audience = this.config.get('OIDC_AUDIENCE', { infer: true });
      if (!issuer || !audience) throw new Error('OIDC configuration is incomplete');
      const { jwtVerify } = await loadJose();
      const result = await jwtVerify(token, await this.getKeySet(), {
        issuer,
        ...(audience === '*' ? {} : { audience }),
      });
      const mapped = mapClaims(result.payload);
      return this.hydrateClerkProfile(mapped);
    } catch {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Bearer token is invalid',
      });
    }
  }
}

@Injectable()
export class DevelopmentTokenVerifier implements OidcTokenVerifier {
  constructor(@Inject(ConfigService) private readonly config: ConfigService<Environment, true>) {}

  async verify(token: string): Promise<AuthPrincipal> {
    try {
      const secret = this.config.get('DEV_AUTH_SECRET', { infer: true });
      const audience = this.config.get('OIDC_AUDIENCE', { infer: true }) ?? 'turntable-api';
      if (!secret) throw new Error('development authentication is not configured');
      const { jwtVerify } = await loadJose();
      const result = await jwtVerify(token, new TextEncoder().encode(secret), {
        issuer: 'turntable-development',
        ...(audience === '*' ? {} : { audience }),
        algorithms: ['HS256'],
      });
      return mapClaims(result.payload);
    } catch {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Bearer token is invalid',
      });
    }
  }
}

/**
 * Used strictly in preview environments where both a real OIDC provider (e.g. Clerk Google/Email)
 * and optional local/preview demo personas are enabled simultaneously. Never enabled in staging or production.
 */
@Injectable()
export class PreviewHybridTokenVerifier implements OidcTokenVerifier {
  constructor(
    private readonly oidc: RemoteOidcTokenVerifier,
    private readonly dev: DevelopmentTokenVerifier,
  ) {}

  async verify(token: string): Promise<AuthPrincipal> {
    const headerSegment = token.split('.')[0];
    if (headerSegment) {
      try {
        const header = JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8')) as {
          alg?: string;
        };
        if (header.alg === 'HS256') {
          return this.dev.verify(token);
        }
      } catch {
        // fall through to OIDC verification
      }
    }
    return this.oidc.verify(token);
  }
}
