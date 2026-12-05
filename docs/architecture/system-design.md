# TurnTable System Design

> **Audience:** Contributors, maintainers, and self-hosters who want a complete, accurate view of how TurnTable is architected, why boundaries exist, how data flows end-to-end, and how the platform scales cleanly.

## 1. Product Goal & Design Principles

TurnTable solves two recurring questions for shared households — **"Whose turn is it?"** and **"Who owes whom?"** — across recurring responsibilities, away periods, swaps/covers, shared expenses, deterministic settlements, activity auditing, and explainable analytics.

Six architectural principles govern every layer of the codebase:

1. **API-first modular monolith (`ADR-001`, `ADR-002`):** One authoritative NestJS 11 + Fastify 5 backend (`apps/api`) owns all domain rules, authorization, and persistence. Every client (`apps/web`, future `apps/mobile`) consumes the generated OpenAPI TypeScript contract (`@turntable/api-client`).
2. **Authoritative relational integrity (`ADR-004`):** PostgreSQL 18 is the sole system of record. Critical invariants (single active owner per household, non-negative monetary bounds, unique idempotency keys, hashed invitation tokens) are enforced both in application services and in database constraints/partial indexes.
3. **Deterministic, auditable math:** Money is stored exclusively as integer minor units (`BigInt` in PostgreSQL, safe integers over JSON) paired with an ISO 4217 currency code. Schedules store UTC instants alongside household IANA timezones (DST-safe). Financial and audit history is soft-archived/voided rather than hard-deleted.
4. **Provider-neutral OIDC authentication (`ADR-003`, `ADR-008`, `ADR-009`):** TurnTable stores zero passwords. The API verifies standard RS256 OIDC JWTs via discovery + remote JWKS, supporting self-hosted Keycloak or hosted Clerk without leaking vendor SDKs into domain modules.
5. **Thin client BFF boundary:** `apps/web` (Next.js 16 App Router PWA) handles UI, installable offline shell, and a thin BFF proxy (`/api/auth/*`, `/api/v1/*`) — never duplicating domain state or querying PostgreSQL directly.
6. **Reliability under retries & concurrency:** Retry-sensitive mutations require `Idempotency-Key` backed by transactional `idempotency_records`. Concurrent edits enforce optimistic `version` locking (`expected_version`) and row-level locking (`SELECT ... FOR UPDATE`) where invariants span multiple rows.

---

## 2. System Context & Container Architecture

```mermaid
flowchart TB
  subgraph Clients["Clients (Desktop & Mobile PWA)"]
    Browser["Web Browser / Installed PWA<br/>(iOS, Android, Desktop)"]
  end

  subgraph WebTier["Web Tier (apps/web — Next.js 16)"]
    UI["App Router Pages & Accessible SVG Charts"]
    BFF["Thin BFF Proxy<br/>/api/auth/* & /api/v1/*"]
    SW["Service Worker (sw.js)<br/>Static cache + offline.html"]
  end

  subgraph Identity["External OIDC Provider"]
    OIDC["Clerk (Cloud) or Keycloak (Self-Hosted)<br/>Google OAuth · Email/Password · RS256 JWKS"]
  end

  subgraph Backend["Backend Tier"]
    API["REST API (apps/api)<br/>NestJS 11 + Fastify 5<br/>39 OpenAPI 3.1 Endpoints"]
    Worker["Async Worker (apps/worker)<br/>NestJS + BullMQ + Outbox Poller"]
  end

  subgraph Data["Data & Messaging Infrastructure"]
    PG[("PostgreSQL 18<br/>Authoritative Store + Outbox")]
    Redis[("Redis<br/>Transient Queues & Probes")]
  end

  subgraph Outbound["Outbound Notifications"]
    Email["Email Delivery<br/>Resend API or Clerk Invitations API"]
  end

  Browser --> UI
  Browser --> SW
  UI --> BFF
  UI <-->|"Sign-in / OAuth / Tickets"| OIDC
  BFF -->|"Bearer RS256 JWT + Idempotency-Key"| API
  API -->|"Discovery + JWKS Verify + Profile Hydration"| OIDC
  API -->|"Prisma 7 (@prisma/adapter-pg)"| PG
  API -->|"Readiness Probe"| Redis
  API -->|"Invitation Emails"| Email
  Worker -->|"Poll outbox_events"| PG
  Worker <-->|"BullMQ Queues"| Redis
```

### Deployable Applications & Shared Packages

| Workspace                | Runtime                         | Responsibility                                                                        |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------- |
| `apps/api`               | Node 24 · NestJS 11 + Fastify 5 | Authoritative REST API, OpenAPI emitter, Prisma schema/migrations, domain engines     |
| `apps/worker`            | Node 24 · NestJS + BullMQ       | Polls `outbox_events` in PostgreSQL and dispatches asynchronous jobs via Redis/BullMQ |
| `apps/web`               | Node 24 · Next.js 16 + React 19 | Mobile-first installable PWA + thin BFF proxy (`/api/auth/*`, `/api/v1/*`)            |
| `apps/mobile`            | Reserved (Expo / React Native)  | Native mobile client boundary sharing `@turntable/api-client`                         |
| `packages/api-client`    | TypeScript                      | Auto-generated OpenAPI types (`schema.d.ts`) + typed fetch wrapper                    |
| `packages/contracts`     | TypeScript                      | Small cross-runtime stable constants                                                  |
| `packages/observability` | TypeScript                      | Structured Pino JSON logger + OpenTelemetry bootstrap                                 |
| `packages/eslint-config` | ESLint 9 flat config            | Shared strict TypeScript + code-quality lint rules                                    |
| `packages/tsconfig`      | TypeScript 5.9                  | Shared strict compiler bases (`base.json`, `nest.json`)                               |
| `packages/test-utils`    | TypeScript                      | Shared test constants                                                                 |

---

## 3. Modular Monolith Structure (`apps/api`)

Inside `apps/api/src/`, every business capability is encapsulated in a cohesive module following a strict four-layer dependency direction:

```text
api/          HTTP Controllers & validated DTOs (class-validator + Swagger decorators)
   │
   ▼
application/  Use-case services, transactions, IdempotencyService, HouseholdAuthorizationService
   │
   ├──► domain/   Pure, framework-free deterministic engines (zero Prisma/HTTP imports)
   │
   └──► infra/    External adapters (Prisma repositories, OIDC verifier, email delivery)
```

### Implemented Domain Modules

| Module (`apps/api/src/`)    | Key Capabilities                                                                                                                                                 | Pure Domain Engine                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `identity/`                 | OIDC RS256 JWKS verification, Clerk profile hydration, `GET /v1/me`, `PATCH /v1/me` (display name + sanitized avatar)                                            | `auth-principal.ts`                  |
| `modules/households/`       | Households, memberships, single-active-owner invariant, ownership transfer, historical member removal, single-use hashed invitations, outbound email delivery    | `household-authorization.service.ts` |
| `modules/responsibilities/` | Recurring & fixed tasks, rotation rosters, away periods, occurrence generation, complete/reopen/skip, live 5-turn preview                                        | `domain/recurrence.ts`               |
| `modules/swaps/`            | Cover & trade-turn swap requests, inbox/outbox filtering, atomic occurrence reassignment on accept                                                               | —                                    |
| `modules/expenses/`         | Shared expenses across 4 split modes (`EQUAL`, `EXACT`, `PERCENTAGE`, `SHARES`), versioned edits, soft voiding                                                   | `domain/split-calculator.ts`         |
| `modules/settlements/`      | Exact per-member net balances, deterministic minimum-transfer settlement suggestions, partial/full recording, soft voiding                                       | `domain/balance-engine.ts`           |
| `modules/analytics/`        | Reconciling spending trends, category breakdown, responsibility on-time & workload metrics, explainable insights with low-sample guardrails (`< 10` completions) | `domain/analytics-engine.ts`         |
| `modules/activity/`         | Immutable household audit stream with cursor pagination and hydrated actor avatars                                                                               | —                                    |
| `modules/notifications/`    | Per-member notification channel/category preferences and push device registrations                                                                               | —                                    |
| `common/`                   | RFC 9457 Problem Details filter, `IdempotencyService`, cursor codec, structured Pino logger                                                                      | —                                    |

---

## 4. Authoritative Data Model & Relational Invariants

PostgreSQL 18 holds 17 domain tables managed via Prisma 7 migrations (`apps/api/prisma/migrations/`):

```mermaid
erDiagram
  users ||--o{ household_memberships : has
  households ||--o{ household_memberships : contains
  households ||--o{ household_invitations : issues
  households ||--o{ tasks : owns
  tasks ||--o{ task_rotation_members : orders
  tasks ||--o{ task_occurrences : schedules
  household_memberships ||--o{ away_periods : declares
  task_occurrences ||--o{ swap_requests : references
  households ||--o{ expenses : tracks
  expenses ||--o{ expense_splits : allocates
  households ||--o{ settlements : records
  household_memberships ||--o| notification_preferences : configures
  users ||--o{ push_devices : registers
  households ||--o{ activity_events : audits
  households ||--o{ outbox_events : emits
  users ||--o{ idempotency_records : deduplicates
```

### Enforced Data Invariants

1. **Exactly one `ACTIVE` `OWNER` per household:** Enforced via a partial unique index in PostgreSQL plus serialized row locking (`SELECT id FROM households WHERE id = $1 FOR UPDATE`) during ownership transfers and member removals.
2. **Historical preservation (no destructive financial/audit deletes):**
   - Removed/departed members transition to `LEFT` or `REMOVED` (`left_at` stamped) while keeping foreign keys intact for historical expenses, splits, occurrences, and activity logs.
   - Voided expenses and settlements remain in PostgreSQL (`status = 'VOIDED'`) and are excluded from active balance and analytics calculations.
   - Archived responsibilities preserve completed history while clearing only future `SCHEDULED` occurrences.
3. **Exact integer money math:** `amount_minor` is stored as `BigInt`. `resolveExpenseSplits()` distributes remainders deterministically so `sum(splits) === expense.amount_minor` holds unconditionally for all 4 split modes.
4. **Derived overdue status:** Overdue is never persisted as mutable state; it is derived deterministically at read time (`status === 'SCHEDULED' && due_at < now`).
5. **Retry-safe idempotency:** `idempotency_records` keys `(actor_user_id, operation_scope, idempotency_key)` with a SHA-256 `request_hash`. Replaying with the same payload returns the exact stored response (including `email_delivery` on invitations); reusing the key with a different payload returns `409 Conflict`.
6. **Transactional outbox:** Domain writes insert into `outbox_events` inside the same database transaction, guaranteeing at-least-once event visibility for `apps/worker`.

---

## 5. Core Request Flows

### 5.1 Authentication & BFF Proxy Flow

```mermaid
sequenceDiagram
  participant U as Browser / Mobile PWA
  participant W as apps/web (BFF Proxy)
  participant IDP as Clerk / Keycloak (OIDC)
  participant A as apps/api (NestJS)
  participant DB as PostgreSQL

  U->>IDP: Sign in (Google OAuth or Email + Password)
  IDP-->>U: Session established
  U->>W: GET /api/v1/me
  W->>W: getEffectiveAccessToken() (Clerk auth() or HttpOnly cookie)
  W->>A: GET /v1/me (Authorization: Bearer <RS256 JWT>)
  A->>IDP: Verify signature via cached JWKS (issuer + audience)
  A->>IDP: Hydrate missing email / displayName / Google avatar (5m TTL cache)
  A->>DB: UserRepository.resolve(oidcSubject) (race-safe P2002 handling)
  DB-->>A: User + active memberships
  A-->>W: 200 MeResponseDto
  W-->>U: 200 JSON (on 401, stale tt_access_token cookie is automatically cleared)
```

**Anti-redirect-loop guarantees:**

- `/api/auth/session` verifies active tokens against `GET /v1/me` before returning `authenticated: true`.
- When strict Clerk OIDC is the sole production provider, stale `tt_access_token` cookies are ignored and deleted automatically on `/api/auth/session` and `/api/v1/*`.
- `apps/web/public/sw.js` (`turntable-pwa-v2`) never intercepts `/api/*` or `/auth/*`, preserving authoritative `Set-Cookie` headers and auth state.

### 5.2 Email Invitation & Onboarding Flow

```mermaid
sequenceDiagram
  participant O as Household Owner
  participant A as apps/api
  participant DB as PostgreSQL
  participant Mail as Clerk Invitations / Resend
  participant R as Invited Roommate (Browser)

  O->>A: POST /v1/households/:id/invitations { invited_email, expires_in_hours }
  A->>DB: Lock household, verify OWNER, store SHA-256(rawToken)
  A->>Mail: Send email pointing to WEB_APP_URL/invite/<rawToken>
  A->>DB: Persist email_delivery on idempotency_records
  A-->>O: 200 InvitationDto { token, email_delivery }
  R->>R: Click email link -> /invite/<rawToken>?__clerk_ticket=...&__clerk_status=sign_up
  R->>R: Persist /invite/<rawToken> in sessionStorage, forward ticket to /signup
  R->>R: Complete signup/signin -> return to /invite/<rawToken>
  R->>A: POST /v1/invitations/<rawToken>/accept
  A->>DB: Lock invitation FOR UPDATE, verify email binding & expiry, activate membership
  A-->>R: 200 MemberDto
```

---

## 6. Security & Privacy Model

| Concern                    | Mitigation                                                                                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password storage           | Zero passwords stored in TurnTable (`ADR-003`).                                                                                                                                                                 |
| Token verification         | RS256 JWKS verification via dynamic ESM `jose`; HS256 dev tokens rejected in `staging`/`production`.                                                                                                            |
| Cross-household access     | Every household endpoint calls `HouseholdAuthorizationService.requireActiveMembership()` or `requireHouseholdOwner()`.                                                                                          |
| Invitation token theft     | Tokens are HMAC-derived from `INVITATION_TOKEN_SECRET`, stored as SHA-256 hashes only, single-use, time-bounded (`1–168h`), optionally email-bound.                                                             |
| Avatar XSS / payload abuse | Client crops uploads on-device (`256×256` WebP/JPEG). Server strictly validates `null`, `https://` (`<= 2,048` chars), or `data:image/(png\|jpeg\|webp);base64,...` (`<= 260 KB`). Rejects SVG/JS/HTTP (`422`). |
| Error leakage              | Global `ProblemDetailsFilter` emits RFC 9457 `application/problem+json` with `trace_id` and no stack traces.                                                                                                    |
| Supply chain               | `pnpm-workspace.yaml` enforces `minimumReleaseAge: 1440` (24h), CodeQL Advanced runs on every push/PR, containers use non-root users.                                                                           |

---

## 7. Deployment & Scalability Topology

TurnTable supports two first-class production topologies without code changes:

1. **Serverless Cloud Stack (Reference live deployment):**
   - `apps/web` → Vercel Next.js project (`turntable-web`)
   - `apps/api` → Independent Vercel Node 24 project (`turntable-api`, Fastify adapter via `apps/api/api/index.js`)
   - Database → Neon Serverless PostgreSQL 18 (pooled `DATABASE_URL` at runtime; `DATABASE_URL_UNPOOLED` for migrations)
   - Identity & Email → Clerk OIDC (`AUTH_MODE=oidc`, `OIDC_ISSUER_URL`, `CLERK_SECRET_KEY`) + optional Resend (`RESEND_API_KEY`, `EMAIL_FROM`)
2. **Self-Hosted Container Stack:**
   - Multi-stage non-root Docker images (`apps/api/Dockerfile`, `apps/worker/Dockerfile`) + Next.js standalone/node server for `apps/web`
   - Managed or self-hosted PostgreSQL 18, Redis 7+, and Keycloak 26.7+ (`docs/runbooks/keycloak.md`)

### Scaling Path

- **Stateless API & Web:** Both `apps/api` and `apps/web` hold zero in-memory session state and scale horizontally behind any load balancer or serverless runtime.
- **Database concurrency:** Row-level locks (`FOR UPDATE`) are scoped per household (`households.id`) or per invitation (`household_invitations.id`), preventing cross-household lock contention.
- **Background work:** Long-running fanout (push notifications, reminder digests, scheduled occurrence sweeps) runs asynchronously in `apps/worker` via PostgreSQL `outbox_events` + Redis/BullMQ queues (`WORKER_CONCURRENCY`).
- **Observability:** Structured JSON logging via Pino (`x-request-id` correlation) and OpenTelemetry OTLP export (`OTEL_EXPORTER_OTLP_ENDPOINT`) are built into both API and worker.

See [docs/runbooks/deployment.md](../runbooks/deployment.md) for step-by-step operational procedures and [docs/adr/README.md](../adr/README.md) for all architecture decision records.
