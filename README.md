# TurnTable

[![CI](https://github.com/subedikushal/TurnTable/actions/workflows/ci.yml/badge.svg)](https://github.com/subedikushal/TurnTable/actions/workflows/ci.yml)
[![CodeQL](https://github.com/subedikushal/TurnTable/actions/workflows/codeql.yml/badge.svg)](https://github.com/subedikushal/TurnTable/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-176B4B.svg)](LICENSE)
[![Node.js 24 LTS](https://img.shields.io/badge/Node.js-24%20LTS-339933.svg)](.nvmrc)

**Whose turn is it, and who owes whom — settled cleanly for shared living.**

TurnTable is an open-source, API-first shared-household coordination platform for recurring responsibilities, turn swaps & covers, away periods, 4-mode shared expenses, deterministic settlements, activity auditing, and explainable household analytics. It ships as a modular pnpm/Turborepo monorepo with a NestJS 11 + Fastify REST API, a BullMQ transactional outbox worker, and a modern minimalist mobile-first Progressive Web App (PWA).

- **Live Web App (PWA):** [https://turntable-web.vercel.app](https://turntable-web.vercel.app)
- **System Design:** [docs/architecture/system-design.md](docs/architecture/system-design.md)
- **Coding Standards:** [docs/coding-standards.md](docs/coding-standards.md)
- **Contributing Guide:** [CONTRIBUTING.md](CONTRIBUTING.md)

---

## Core Capabilities

- **Recurring Responsibilities & Fair Rotations:** Fixed or rotating schedules in household IANA timezones (DST-safe), live 5-turn previews, away periods that cleanly skip absent roommates, derived overdue status, and atomic complete/reopen/skip actions.
- **Swaps & Covers:** Request a one-off cover or turn trade with another roommate; accepting atomically reassigns occurrences without corrupting the base rotation.
- **Shared Expenses (4 Split Modes):** `EQUAL`, `EXACT`, `PERCENTAGE`, and `SHARES` allocations computed exclusively in integer minor units (`BigInt`) with deterministic remainder distribution, optimistic versioned edits, and soft voiding.
- **Deterministic Balances & Settlements:** Exact net balances, minimum-transfer settlement suggestions, partial or full settlement recording, and full audit trail preservation.
- **Explainable Analytics (`/insights`):** Reconciling weekly spend trends, category breakdowns, on-time completion & workload balance metrics with low-sample guardrails (`< 10` completions), and accessible numeric tables paired with every chart.
- **Google & Email OIDC Login + Profile Studio (`/profile`):** Zero stored passwords — provider-neutral RS256 JWKS verification supporting both hosted **Clerk** (Google OAuth + Email/Password) and self-hosted **Keycloak**, on-device `256×256` avatar cropping, minimalist studio presets, and real outbound email invitations (Clerk Invitations API or Resend).
- **Installable Mobile PWA:** Responsive desktop sidebar and safe-area mobile 5-tab navigation (`Home`, `Tasks`, `Expenses`, `Insights`, `Household`), `manifest.webmanifest`, offline shell, and WCAG 2.2 AA accessibility.

---

## Architecture Overview

```mermaid
flowchart LR
  User["Desktop & Mobile PWA"] --> Web["apps/web<br/>Next.js 16 + Thin BFF"]
  Web -->|"Bearer RS256 JWT"| API["apps/api<br/>NestJS 11 + Fastify 5"]
  Web <-->|"Google / Email OIDC"| IDP["Clerk or Keycloak"]
  API -->|"JWKS + Hydration"| IDP
  API --> PG[("PostgreSQL 18<br/>Prisma 7 + Outbox")]
  API -->|"Email Invites"| Mail["Resend / Clerk"]
  Worker["apps/worker<br/>NestJS + BullMQ"] --> PG
  Worker <--> Redis[("Redis")]
```

Read the full architecture, ERD, sequence flows, security model, and scaling topology in **[docs/architecture/system-design.md](docs/architecture/system-design.md)**.

---

## Repository Structure

```text
TurnTable/
├── apps/
│   ├── api/                 # NestJS 11 + Fastify 5 REST API (39 OpenAPI endpoints, Prisma 7, domain engines)
│   ├── worker/              # Standalone NestJS + BullMQ worker & PostgreSQL outbox dispatcher
│   ├── web/                 # Next.js 16 minimalist mobile-first PWA + thin BFF proxy + Playwright E2E
│   └── mobile/              # Reserved boundary for Expo / React Native client
├── packages/
│   ├── api-client/          # Auto-generated OpenAPI TypeScript types & typed fetch client
│   ├── contracts/           # Stable cross-runtime constants
│   ├── eslint-config/       # Shared strict ESLint 9 flat config
│   ├── observability/       # Structured Pino logger & OpenTelemetry bootstrap
│   ├── test-utils/          # Shared test fixtures & constants
│   └── tsconfig/            # Shared strict TypeScript bases
├── docs/
│   ├── architecture/        # Master system design & plan deltas
│   ├── adr/                 # Architecture Decision Records (ADR-001 – ADR-009)
│   ├── api/                 # Generated OpenAPI 3.1 contract & phase addenda
│   ├── runbooks/            # Local development, Keycloak, verification & production deployment guides
│   └── coding-standards.md  # Enforced monorepo engineering standards
├── infra/docker/            # Local Keycloak realm & PostgreSQL initialization
├── .github/                 # CI, CodeQL, Dependabot, CODEOWNERS, PR & Issue templates
└── TurnTable_Coding_Handoff_Package/  # Read-only reference specifications (do not edit)
```

---

## Quick Start (Local Development)

### Prerequisites

- **Node.js 24 LTS** (see `.nvmrc`)
- **pnpm 11.16.0** via Corepack (`corepack enable`)
- **Docker** (PostgreSQL 18, Redis, Keycloak, and Testcontainers integration tests)

### Setup & Run

```bash
corepack enable
pnpm install
cp .env.example .env
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed    # Optional: deterministic 90-day 3-roommate fixtures (Maple St. Loft)
pnpm dev
```

| Local Endpoint         | URL                                       |
| ---------------------- | ----------------------------------------- |
| Web App (PWA)          | `http://localhost:3001`                   |
| REST API               | `http://localhost:3000`                   |
| Swagger UI             | `http://localhost:3000/docs`              |
| OpenAPI 3.1 JSON       | `http://localhost:3000/docs/openapi.json` |
| Keycloak Admin Console | `http://localhost:8080/admin/`            |

For offline/local multi-persona testing without setting up Keycloak users, set `AUTH_MODE=development` in `.env` and choose a seeded persona on `http://localhost:3001/login`. To test real local OIDC with Keycloak, run `pnpm auth:oidc:check` and `pnpm auth:oidc:verify`.

---

## Common Commands

```bash
# Quality & verification
pnpm check              # format:check, lint, typecheck, unit tests, openapi:check, build
pnpm format             # Format entire workspace with Prettier
pnpm test               # Unit tests across all apps & packages
pnpm test:integration   # Real PostgreSQL 18 + Redis Testcontainers integration tests
pnpm test:e2e           # Playwright Firefox desktop + mobile E2E suite (requires local API + Web)

# Database & OpenAPI contract
pnpm db:generate        # Regenerate Prisma Client
pnpm db:migrate         # Apply committed SQL migrations
pnpm db:migrate:dev     # Create/develop a new migration locally
pnpm db:seed            # Seed deterministic local fixtures
pnpm openapi:generate   # Regenerate OpenAPI JSON and @turntable/api-client types
pnpm openapi:check      # Verify generated contract & client have zero uncommitted drift
```

---

## Documentation Index

| Document                                                                 | Purpose                                                                 |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| [docs/architecture/system-design.md](docs/architecture/system-design.md) | End-to-end architecture, ERD, sequence flows, invariants, and scaling   |
| [docs/coding-standards.md](docs/coding-standards.md)                     | TypeScript, NestJS, Prisma, OpenAPI, PWA, accessibility & testing rules |
| [docs/adr/README.md](docs/adr/README.md)                                 | Index of all Architecture Decision Records (`ADR-001` – `ADR-009`)      |
| [docs/runbooks/deployment.md](docs/runbooks/deployment.md)               | Production deployment on Vercel + Neon + Clerk or self-hosted Docker    |
| [docs/runbooks/keycloak.md](docs/runbooks/keycloak.md)                   | Self-hosted Keycloak production hardening & operations                  |
| [docs/runbooks/local-development.md](docs/runbooks/local-development.md) | Detailed local development workflow                                     |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                       | Contributor onboarding, PR checklist & Conventional Commits             |
| [SECURITY.md](SECURITY.md)                                               | Vulnerability reporting & architectural security boundaries             |
| [CHANGELOG.md](CHANGELOG.md)                                             | Release history                                                         |

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.

TurnTable is open-source software licensed under the [MIT License](LICENSE).
