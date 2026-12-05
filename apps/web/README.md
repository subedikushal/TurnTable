# TurnTable Web (`@turntable/web`)

Minimalist, mobile-first Next.js 16 App Router web client and installable Progressive Web App (PWA) for TurnTable.

## Architecture Boundaries

- **Thin BFF proxy only:** Route handlers under `src/app/api/auth/*` and `src/app/api/v1/[...path]` handle authentication token extraction, stale-cookie eviction, and HTTP proxying to `API_BASE_URL`. No business logic or database access lives in Next.js.
- **Generated API contract:** All request/response types come from `@turntable/api-client` (`packages/api-client/src/generated/schema.d.ts`).
- **Dual OIDC support:** Automatically enables Clerk Google + Email sign-in/sign-up (`/login`, `/signup`) when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are configured; falls back cleanly to self-hosted Keycloak PKCE (`/auth/callback`) or local multi-persona dev login (`AUTH_MODE=development` in `local`/`test`).
- **Profile & Avatar Studio (`/profile`):** On-device `256×256` square image cropping (`src/lib/avatar-crop.ts`), minimalist studio presets, display name updates, and connected account security.
- **Installable PWA:** Ships `manifest.webmanifest`, service worker `public/sw.js` (immutable static assets + `/offline.html`; never intercepts `/api/*` or `/auth/*`), safe-area bottom 5-tab navigation, and WCAG 2.2 AA accessible charts with numeric tables.

## Commands

```bash
pnpm --filter @turntable/web dev        # Development server on http://localhost:3001
pnpm --filter @turntable/web build      # Production build + TypeScript check
pnpm --filter @turntable/web test       # Vitest unit tests
pnpm --filter @turntable/web test:e2e   # Playwright Firefox desktop + mobile E2E suite
```
