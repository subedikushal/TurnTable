# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the `main` branch and the current minor release line.

| Version          | Supported |
| ---------------- | --------- |
| `0.1.x` / `main` | Yes       |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues or pull requests.**

To report a security issue privately:

1. Use **GitHub Private Vulnerability Reporting** via the **Security → Advisories → Report a vulnerability** button in this repository (`https://github.com/subedikushal/TurnTable/security/advisories/new`).
2. Include:
   - Affected component (`apps/api`, `apps/web`, `apps/worker`, `packages/*`, or deployment config)
   - Clear reproduction steps or proof of concept
   - Impact assessment (e.g., cross-household data exposure, auth bypass, XSS, SSRF)
   - Any suggested remediation

We aim to acknowledge reports within **72 hours** and provide a remediation plan or status update within **7 days**.

## Architectural Security Boundaries

TurnTable is designed around explicit defense-in-depth guarantees:

- **No password storage (`ADR-003` / `ADR-008` / `ADR-009`):** TurnTable stores zero password hashes. Production authentication validates signed OIDC JWTs via remote RS256 JWKS (`OIDC_ISSUER_URL`). The local HS256 development verifier is rejected outside `APP_ENV=local|test|preview`.
- **Household tenant isolation (`ADR-007`):** Every household-scoped endpoint verifies an `ACTIVE` membership (or `OWNER` role for administrative mutations) inside `HouseholdAuthorizationService` before reading or mutating records. `LEFT` and `REMOVED` memberships are retained only for historical audit integrity and grant zero access.
- **Single-use hashed invitations:** Raw invitation tokens are derived deterministically per idempotency key with `INVITATION_TOKEN_SECRET`, returned only once on creation, and stored exclusively as SHA-256 hashes (`token_hash`) in PostgreSQL.
- **Avatar upload sanitization:** `PATCH /v1/me` accepts only `null`, `https://` URLs (`<= 2,048` characters), or base64-encoded raster data URIs (`image/png`, `image/jpeg`, `image/webp`, `<= 260 KB`). `image/svg+xml`, `http://`, and `javascript:` payloads are rejected with `422 VALIDATION_ERROR`.
- **Thin BFF session handling:** `apps/web` stores cookies as `HttpOnly`, `SameSite=Lax`, and `Secure` outside local/test, validates tokens against `/v1/me` on session probes, and automatically evicts stale or rejected cookies.
- **Supply-chain hygiene:** `pnpm-workspace.yaml` enforces a 24-hour minimum release age (`minimumReleaseAge: 1440`), CI runs CodeQL Advanced and Dependabot alerts, and Docker images run as non-root users.
- **Secrets management:** Never commit `.env` files, database URLs, OIDC client secrets, `CLERK_SECRET_KEY`, `RESEND_API_KEY`, or `INVITATION_TOKEN_SECRET`. Rotate credentials immediately if accidental exposure is suspected.
