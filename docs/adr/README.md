# Architecture Decision Records (ADRs)

TurnTable records significant architectural decisions in numbered, immutable Markdown documents so contributors understand not just _what_ the system does, but _why_ each boundary exists.

| ADR                                                             | Title                                                            | Status   |
| --------------------------------------------------------------- | ---------------------------------------------------------------- | -------- |
| [ADR-001](ADR-001-api-first-modular-monolith.md)                | API-First Modular Monolith                                       | Accepted |
| [ADR-002](ADR-002-rest-openapi-contract.md)                     | REST and OpenAPI 3.1 Contract-First Boundary                     | Accepted |
| [ADR-003](ADR-003-oidc-authentication.md)                       | External OIDC Authentication (No Stored Passwords)               | Accepted |
| [ADR-004](ADR-004-prisma-postgresql-persistence.md)             | Prisma 7 and PostgreSQL 18 Authoritative Persistence             | Accepted |
| [ADR-005](ADR-005-redis-bullmq-worker.md)                       | Redis and BullMQ Background Worker with Transactional Outbox     | Accepted |
| [ADR-006](ADR-006-phase1-household-contract-correction.md)      | Phase 1 Household Contract Corrections                           | Accepted |
| [ADR-007](ADR-007-household-tenancy-and-invitation-security.md) | Household Tenancy Isolation and Hashed Single-Use Invitations    | Accepted |
| [ADR-008](ADR-008-self-hosted-keycloak.md)                      | Self-Hosted Keycloak Reference Identity Provider                 | Accepted |
| [ADR-009](ADR-009-cloud-oidc-avatars-and-email-invitations.md)  | Cloud OIDC (Clerk), User Avatars, and Outbound Email Invitations | Accepted |

## Adding a New ADR

1. Copy the structure of an existing ADR (`Status`, `Date`, `Context`, `Decisions`, `Consequences`).
2. Number sequentially (`ADR-010-<kebab-slug>.md`).
3. Add a row to this index table in the same pull request.
