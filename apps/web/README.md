# TurnTable Web (Installable Mobile PWA + Desktop)

Modern, minimalist Next.js 16 App Router web application and installable Progressive Web App (PWA) for TurnTable.

- Consumes the generated REST/OpenAPI client (`@turntable/api-client`) through a thin BFF session/proxy boundary (`/api/auth/*`, `/api/v1/*`) — no business logic is duplicated in Next.js.
- Supports both self-hosted Keycloak OIDC Authorization Code + PKCE (`/auth/callback`) and local multi-user demo login when `AUTH_MODE=development` in `APP_ENV=local|test`.
- Installable on iOS and Android (`manifest.webmanifest`, service worker `/sw.js`, offline shell `/offline.html`, safe-area mobile bottom navigation, touch-friendly bottom sheets).

```bash
pnpm --filter @turntable/web dev   # runs on http://localhost:3001
```
