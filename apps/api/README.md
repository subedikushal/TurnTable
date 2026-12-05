# TurnTable API (`@turntable/api`)

Authoritative NestJS 11 + Fastify 5 REST API for TurnTable. Owns all domain business rules, authorization, PostgreSQL 18 persistence via Prisma 7 (`@prisma/adapter-pg`), OpenAPI 3.1 contract emission, and outbound invitation email delivery.

## Module Structure

```text
src/
├── common/               # ProblemDetailsFilter (RFC 9457), IdempotencyService, cursor codec, Pino logger
├── config/               # Zod environment validation (fail-fast startup)
├── health/               # /health/live and /health/ready probes
├── identity/             # OIDC RS256 JWKS verifier, Clerk hydration, GET/PATCH /v1/me
├── infrastructure/       # PrismaService and RedisService adapters
└── modules/
    ├── households/       # Households, memberships, invitations, InvitationEmailService
    ├── responsibilities/ # Tasks, recurrence engine, occurrences, away periods
    ├── swaps/            # Cover & trade-turn swap requests
    ├── expenses/         # 4-mode split calculator (EQUAL, EXACT, PERCENTAGE, SHARES), soft voiding
    ├── settlements/      # Deterministic balances & minimum-transfer settlement engine
    ├── analytics/        # Explainable spending & responsibility insights with low-sample guardrails
    ├── activity/         # Immutable household audit trail
    └── notifications/    # Notification preferences & push device registrations
```

Each module separates `api/` (controllers & DTOs), `application/` (use-cases & transactions), `domain/` (pure unit-tested engines), and `infra/` (database/external adapters).

## Commands

```bash
pnpm --filter @turntable/api dev               # Watch mode on :3000
pnpm --filter @turntable/api test              # Unit tests
pnpm --filter @turntable/api test:integration  # Testcontainers PostgreSQL 18 + Redis tests
pnpm --filter @turntable/api openapi:generate  # Emit docs/api/openapi.generated.json
pnpm --filter @turntable/api openapi:compat    # Verify against baseline + phase addenda
```

## Production Container

```bash
docker build -f apps/api/Dockerfile -t turntable-api:local .
```

See [docs/architecture/system-design.md](../../docs/architecture/system-design.md) and [docs/runbooks/deployment.md](../../docs/runbooks/deployment.md) for deployment details.
