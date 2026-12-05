# ADR-009: Cloud OIDC (Clerk), User Avatars, and Outbound Email Invitations

- **Status:** Accepted
- **Date:** 2026-12-05
- **Supersedes / Extends:** Extends ADR-003 (OIDC Authentication), ADR-007 (Household Tenancy and Invitation Security), and ADR-008 (Self-Hosted Keycloak)

## Context

TurnTable's local development and self-hosted reference stack uses Keycloak (`ADR-008`). For hosted cloud deployments (such as Vercel + Neon PostgreSQL), operating a separate self-hosted Keycloak cluster with Google OAuth credentials and SMTP infrastructure adds operational friction for teams who want immediate Google and Email sign-in, user profile avatars, and real outbound email invitations.

## Decisions

### 1. Provider-Neutral OIDC Verification Supporting Both Clerk and Keycloak

- `apps/api` continues verifying standard RS256 OIDC JWTs via `.well-known/openid-configuration` + remote JWKS (`RemoteOidcTokenVerifier`), keeping zero vendor auth SDK imports inside business modules.
- Added support for `OIDC_AUDIENCE=*` (for OIDC providers whose default session JWTs omit `aud`) and optional Clerk Backend API profile hydration (`CLERK_SECRET_KEY`) with a 5-minute in-memory TTL cache to populate `email`, `displayName`, and Google `avatarUrl` on first sign-in.
- `apps/web` conditionally enables `@clerk/nextjs` (`apps/web/src/proxy.ts`, `AuthProvider`, `/login/[[...rest]]`, `/signup/[[...rest]]`) only when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are present. When absent, local Keycloak PKCE and local `AUTH_MODE=development` workflows work unchanged.
- In strict production mode (`APP_ENV=production`), development HS256 login is disabled and stale `tt_access_token` cookies are ignored and evicted automatically to prevent redirect loops.

### 2. User Avatars (`users.avatar_url`)

- Added nullable `avatar_url TEXT` to `users` (`20261204180000_user_avatar_url/migration.sql`) and exposed `avatar_url` in `UserDto`, `HouseholdMemberDto`, and `ActivityActorDto` (synchronized with `phase0-contract-addendum.yaml` and `phase1-contract-addendum.yaml`).
- Extended `PATCH /v1/me` to accept `display_name` and validated `avatar_url`:
  - Permits `null` (reverts to deterministic initials), `https://` URLs (`<= 2,048` characters), or compressed raster data URIs `data:image/(png|jpeg|webp);base64,...` (`<= 260,000` characters).
  - Strictly rejects `data:image/svg+xml`, `http://`, and `javascript:` with `422 VALIDATION_ERROR`.
- `apps/web/src/app/profile/page.tsx` crops uploaded photos on-device to `256×256` WebP/JPEG (`~15–35 KB`), requiring zero external object storage while keeping database payloads small.
- `UserRepository.resolve()` backfills provider avatars (e.g., Google photo) only when `user.avatarUrl` is `null`, never overwriting a custom TurnTable avatar.

### 3. Outbound Household Invitation Emails

- Added `InvitationEmailService` (`apps/api/src/modules/households/infra/invitation-email.service.ts`) invoked after committing a non-replayed email-bound invitation:
  1. **Resend** (`RESEND_API_KEY` + `EMAIL_FROM`) when explicitly configured for custom-domain branded emails.
  2. **Clerk Invitations API** (`POST https://api.clerk.com/v1/invitations`, `notify: true`, `ignore_existing: true`) automatically when `CLERK_SECRET_KEY` is configured, revoking stale pending Clerk invites on duplicate retries.
  3. Graceful `NOT_CONFIGURED` fallback in local/test environments without breaking invitation link creation.
- Outbound email runs outside the database transaction and stores the resulting `email_delivery` metadata back onto `idempotency_records` so idempotent replays return identical responses without sending duplicate emails.
- `/invite/[token]` forwards Clerk `__clerk_ticket` sign-up/sign-in redirects and persists the pending invite return path in `sessionStorage` so newly invited roommates automatically land back on `/invite/[token]` after completing account creation.

## Consequences

- Hosted deployments get Google + Email login, profile avatar studio, and working email invitations out of the box with zero extra storage or SMTP infrastructure.
- Self-hosted deployments using Keycloak, PostgreSQL, Redis, and optional Resend remain first-class and unaffected.
- No password hashes are stored in TurnTable's database under either auth provider.
