# TurnTable Coding Standards

These standards apply across every application and package in the TurnTable monorepo. Most rules are enforced automatically by TypeScript, ESLint, Prettier, Prisma, and CI (`pnpm check`).

---

## 1. TypeScript & Language Standards

- **Strict mode everywhere:** All workspaces inherit `@turntable/tsconfig/base.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Avoid `any`; narrow unknown values with Zod or explicit type guards.
- **Type-only imports:** Always use `import type { ... }` for types (`@typescript-eslint/consistent-type-imports: error`).
- **Async safety:** Every Promise must be awaited, returned, or explicitly voided with error handling (`@typescript-eslint/no-floating-promises`, `@typescript-eslint/no-misused-promises`).
- **Equality & declarations:** Use `===` / `!==` (`eqeqeq`), `const` by default (`prefer-const`), never `var` (`no-var`), and concise object literals (`object-shorthand`).
- **Formatting:** Prettier is authoritative (`.prettierrc.json`: 100 char width, single quotes, trailing commas, semicolons) alongside `.editorconfig` (UTF-8, LF, 2 spaces). Run `pnpm format` before committing; CI enforces `pnpm format:check`.

---

## 2. Backend Standards (`apps/api` & `apps/worker`)

### Module Boundaries

- Organize each feature under `apps/api/src/modules/<domain>/` with explicit subdirectories:
  - `api/` — NestJS controllers and `class-validator` + `@nestjs/swagger` DTOs
  - `application/` — Use-case services, transaction orchestration, authorization checks
  - `domain/` — Pure deterministic business logic (zero NestJS, Prisma, or HTTP imports)
  - `infra/` — Prisma repositories, OIDC clients, external HTTP/email adapters
- Business modules must never import vendor auth SDKs (Clerk/Keycloak) directly; depend on `AuthPrincipal` and injected port interfaces (`OidcTokenVerifier`).

### Data, Money & Time Invariants

- **Money:** Store and calculate monetary values strictly in integer minor units (`BigInt` in Prisma, integer numbers over JSON) alongside an ISO 4217 currency code. Never use floating-point arithmetic for currency allocation or settlement math.
- **Time:** Persist timestamps in UTC (`DateTime @db.Timestamptz(6)`). Use IANA timezone strings (`household.timezone`) for local date boundaries, recurrence scheduling, and UI date defaults (`todayInTimezone`).
- **Soft archival/voiding:** Never hard-delete financial (`expenses`, `settlements`), audit (`activity_events`), or historical membership (`household_memberships`) records.
- **Idempotency & concurrency:**
  - Retry-sensitive mutations (`POST` / `DELETE` commands) must use `IdempotencyService.execute(...)` with `Idempotency-Key`.
  - Mutable entities (`households`, `tasks`, `expenses`) must check `expected_version` and increment `version` atomically inside a transaction.
  - Multi-row invariants (owner uniqueness, invitation acceptance, swaps) must lock rows deterministically (`SELECT ... FOR UPDATE`) and never hold database transactions open across outbound network calls.

### Error Handling & Observability

- Return errors via NestJS exceptions mapped by `ProblemDetailsFilter` to RFC 9457 `application/problem+json` with stable machine-readable `code` values (`VALIDATION_ERROR`, `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VERSION_CONFLICT`, `DEPENDENCY_UNAVAILABLE`).
- Log structured events via injected `APP_LOGGER` (Pino). **Never** log bearer tokens, cookies, raw invitation tokens, secrets, or sensitive personal data.
- Validate all environment variables at startup in `apps/api/src/config/environment.ts` (`zod`); fail fast with actionable error messages.

### Prisma & Migrations

- Keep `apps/api/prisma/schema.prisma` formatted and explicit (`@@map` snake_case table names, `@map` snake_case columns).
- Review every generated SQL migration under `apps/api/prisma/migrations/` before committing. Express DB-only constraints (check constraints, partial unique indexes like single active owner) directly in SQL migrations and cover upgrade paths in `apps/api/test/migrations.integration.spec.ts`.

---

## 3. OpenAPI-First Contract Standards

- **Single source of truth:** NestJS controller & DTO Swagger decorators generate `docs/api/openapi.generated.json`, which generates `packages/api-client/src/generated/schema.d.ts`.
- Never hand-duplicate backend DTO interfaces in `apps/web` or `apps/mobile`; import schema types via `@turntable/api-client`.
- After any API contract change, run:
  ```bash
  pnpm openapi:generate
  pnpm --filter @turntable/api-client build
  pnpm openapi:check
  ```
- Keep `TurnTable_Coding_Handoff_Package/` untouched and keep `docs/api/phase0-contract-addendum.yaml` / `docs/api/phase1-contract-addendum.yaml` synchronized with intentional contract extensions.

---

## 4. Frontend & Mobile PWA Standards (`apps/web`)

- **Thin BFF boundary:** Next.js route handlers (`/api/auth/*`, `/api/v1/[...path]`) handle only auth token resolution, cookie hygiene, and HTTP proxying to `API_BASE_URL`. Never query databases or re-implement business rules in Next.js.
- **Design system:** Minimalist, calm visual hierarchy built on CSS design tokens (`apps/web/src/app/globals.css`). Use `tabular-nums` for every monetary figure, balance, count, and table metric.
- **Mobile-first & installable PWA:**
  - Design for `390×844` mobile viewports with zero horizontal overflow (`scrollWidth <= innerWidth`), safe-area padding (`env(safe-area-inset-*)`), and `>= 44px` touch targets.
  - Keep `public/sw.js` restricted to immutable static assets and `/offline.html`; never intercept `/api/*` or `/auth/*`.
- **Accessibility (WCAG 2.2 AA):**
  - Semantic HTML landmarks (`<main>`, `<nav>`, `<header>`), accessible button labels (`aria-label` on icon buttons), keyboard-navigable sheets/dialogs, `role="alert"` on error banners.
  - Every chart/visualization must provide an accessible numeric alternative (e.g., "View values" table toggle).
  - Respect `prefers-reduced-motion`.

---

## 5. Testing Pyramid

Every change must include proportional test coverage:

| Layer                            | Location                                                                        | Command                 | Requirement                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| Pure domain & service unit tests | `apps/*/src/**/*.spec.ts`, `packages/*/src/**/*.spec.ts`                        | `pnpm test`             | Mandatory for domain math, validation, recurrence, splits, balances, email adapters                        |
| Real DB/Redis integration tests  | `apps/api/test/*.integration.spec.ts`, `apps/worker/test/*.integration.spec.ts` | `pnpm test:integration` | Uses real PostgreSQL 18 + Redis via Testcontainers (no in-memory DB fakes)                                 |
| OpenAPI baseline & drift gate    | `apps/api/scripts/check-openapi-baseline.ts`                                    | `pnpm openapi:check`    | Mandatory on every PR                                                                                      |
| Browser E2E (Desktop + Mobile)   | `apps/web/e2e/turntable.e2e.spec.ts`                                            | `pnpm test:e2e`         | Playwright Firefox covering multi-roommate flows, auth/cookie stability, PWA, and mobile viewport overflow |

---

## 6. Git & Review Conventions

- Use [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<optional scope>): <short imperative summary>` (e.g., `feat(api): add email delivery for household invitations`, `fix(web): evict stale access cookies on 401`).
- Keep commits atomic and green (`pnpm check` passes before pushing).
- Document architectural decisions in a numbered ADR (`docs/adr/ADR-XXX-<slug>.md`) whenever introducing new external services, changing security boundaries, or altering core invariants.
