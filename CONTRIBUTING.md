# Contributing to TurnTable

Thank you for your interest in contributing to TurnTable! This guide explains how to set up the workspace, follow our engineering standards, and submit pull requests that move smoothly through review and CI.

Please review our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

## Governance & Reference Artifacts

- **`TurnTable_Coding_Handoff_Package/`** is a read-only reference baseline. Never modify files inside that directory.
- Architectural changes that introduce new infrastructure, alter security boundaries, or change contract invariants require an Architecture Decision Record under `docs/adr/`. See [docs/adr/README.md](docs/adr/README.md).
- Read [docs/architecture/system-design.md](docs/architecture/system-design.md) and [docs/coding-standards.md](docs/coding-standards.md) before opening non-trivial changes.

## Prerequisites

- **Node.js 24 LTS** (pinned in `.nvmrc` / `.node-version`)
- **pnpm 11.16.0** via Corepack (`corepack enable`)
- **Docker** (for local PostgreSQL 18, Redis, Keycloak, and Testcontainers integration tests)

## Local Development Setup

```bash
corepack enable
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Services started locally:

| Service                | Default URL                    |
| ---------------------- | ------------------------------ |
| Web PWA (`apps/web`)   | `http://localhost:3001`        |
| REST API (`apps/api`)  | `http://localhost:3000`        |
| OpenAPI / Swagger UI   | `http://localhost:3000/docs`   |
| Keycloak Admin Console | `http://localhost:8080/admin/` |

## Contribution Workflow

1. **Discuss large changes first:** Open a GitHub issue for new features, schema migrations, or architectural changes before investing significant effort.
2. **Branch from `main`:** Use descriptive branch names such as `feat/expense-attachments`, `fix/dst-recurrence-edge`, or `docs/system-design`.
3. **Keep changes focused:** Prefer small, single-purpose pull requests with clear tests rather than sweeping mixed diffs.
4. **Follow Conventional Commits:**
   - `feat(api): ...` — new user-facing capability
   - `fix(web): ...` — bug fix
   - `docs: ...` — documentation only
   - `refactor(api): ...` — structural change without behavior change
   - `test: ...` — test additions or fixes
   - `chore(ci): ...` — tooling, dependencies, or CI changes

## Non-Negotiable Engineering Rules

1. **API-first OpenAPI contract:** Never hand-duplicate backend DTO types in `apps/web` or `apps/mobile`. After changing any controller or DTO in `apps/api`, run:
   ```bash
   pnpm openapi:generate
   pnpm --filter @turntable/api-client build
   pnpm openapi:check
   ```
   Commit both `docs/api/openapi.generated.json` and `packages/api-client/src/generated/schema.d.ts`.
2. **Database migrations:** Create schema changes through Prisma migrations and manually review generated SQL for constraints, partial indexes, and backward-compatible upgrades. Never hard-delete financial, settlement, or audit records — use soft archival/voiding.
3. **Domain invariants:**
   - Represent money exclusively as integer minor units (`BigInt` / integer cents) paired with ISO 4217 currency codes — never floating-point currency math.
   - Store instants in UTC and apply IANA household timezones only at calendar/scheduling boundaries.
   - Guard retry-sensitive writes with `Idempotency-Key` and concurrent edits with optimistic `version` locking.
   - Never store user passwords in TurnTable's database (OIDC only).
4. **Thin web BFF:** `apps/web` is a presentation layer plus thin auth/session BFF proxy (`/api/auth/*`, `/api/v1/*`). Never implement business rules or database queries inside Next.js.

## Verification Checklist Before Opening a PR

Run the full verification suite locally (requires Docker for integration tests):

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm openapi:check
pnpm build
```

For UI or end-to-end changes, also run the Playwright E2E suite against local API + Web:

```bash
pnpm test:e2e
```

## Pull Request Process

- Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely.
- Include screenshots or recordings for visual/UX changes (desktop and mobile).
- Ensure every CI workflow (`CI` quality + containers and `CodeQL Advanced`) passes without warnings.
- Maintainers review PRs for correctness, domain invariant safety, security boundaries, accessibility, and maintainability.
