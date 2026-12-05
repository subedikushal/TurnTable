# Changelog

All notable changes to TurnTable are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Open-source governance suite: MIT `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md`, GitHub issue/PR templates, and `CODEOWNERS`.
- Comprehensive system design specification (`docs/architecture/system-design.md`), coding standards guide (`docs/coding-standards.md`), production deployment runbook (`docs/runbooks/deployment.md`), and `ADR-009` (cloud OIDC, avatars, and email invitations).
- Cross-editor `.editorconfig`, VS Code workspace settings/extensions, root `pnpm check` script, and CI formatting enforcement (`pnpm format:check`).

## [0.1.0] - 2026-12-05

### Added

- **Core API (`apps/api`):** Full NestJS 11 + Fastify 5 REST API implementing 39 OpenAPI 3.1 endpoints across Identity, Households & Invitations, Responsibilities & Away Periods, Swaps & Covers, 4-mode Shared Expenses (`EQUAL`, `EXACT`, `PERCENTAGE`, `SHARES`), Deterministic Balances & Settlements, Explainable Analytics, Activity Audit Feed, and Notification Preferences.
- **Worker (`apps/worker`):** Standalone NestJS + BullMQ + Redis worker with PostgreSQL transactional outbox polling and event dispatching.
- **Web App / PWA (`apps/web`):** Modern minimalist, mobile-first installable Next.js 16 Progressive Web App with safe-area mobile navigation, offline shell, accessible SVG charts with numeric value tables, and thin BFF proxy consuming the generated `@turntable/api-client`.
- **Google & Email OIDC Login:** Provider-neutral RS256 JWKS verification supporting both self-hosted Keycloak and hosted Clerk OIDC (Google OAuth + Email/Password) with profile hydration.
- **Profile & Avatar Studio (`/profile`):** `users.avatar_url` migration, validated `PATCH /v1/me` updates, on-device `256×256` square image cropping/compression, 6 minimalist presets, and avatar display across all household views.
- **Email Invitations:** Outbound household invitation emails via Resend or Clerk Invitations API with ticket-aware `/invite/[token]` onboarding and copy-link / `mailto:` fallbacks.
- **Testing & CI:** Unit tests, Testcontainers PostgreSQL 18 + Redis integration tests, OpenAPI contract compatibility gates, Playwright Firefox desktop & mobile E2E suite, GitHub Actions CI, and CodeQL Advanced.
