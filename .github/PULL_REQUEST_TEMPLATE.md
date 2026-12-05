## Summary

<!-- Describe what this PR changes and why. Link related issues (e.g., Closes #123). -->

## Type of Change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] Feature (non-breaking change that adds functionality)
- [ ] Breaking change (API, database schema, or config change requiring migration)
- [ ] Documentation / architecture / ADR update
- [ ] Refactor / chore / CI improvement

## Architecture & Contract Checklist

- [ ] `TurnTable_Coding_Handoff_Package/` was **not** modified
- [ ] If API endpoints or DTOs changed: ran `pnpm openapi:generate`, rebuilt `@turntable/api-client`, and committed generated artifacts
- [ ] If Prisma schema changed: reviewed generated SQL migration for constraints, indexes, and zero-downtime compatibility
- [ ] Financial values use integer minor units (`BigInt` / integer cents) and timestamps use UTC + household IANA timezones
- [ ] Retry-sensitive mutations enforce `Idempotency-Key` and concurrent edits enforce optimistic `version` locking
- [ ] No secrets, tokens, or personal data logged or committed

## Verification

<!-- List exact commands run and outcomes (e.g., pnpm check, pnpm test:integration, pnpm test:e2e). -->

- [ ] `pnpm format:check`
- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm test:integration`
- [ ] `pnpm openapi:check`
- [ ] `pnpm build`

## Screenshots / Recordings (UI changes)

<!-- Attach desktop and mobile (390×844) screenshots if UI or layout changed. -->
