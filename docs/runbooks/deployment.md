# Production Deployment Runbook

TurnTable can be deployed either as a **serverless cloud stack** (Vercel + Neon PostgreSQL + Clerk OIDC) or as a **self-hosted container stack** (Docker + PostgreSQL 18 + Redis + Keycloak). Both use the exact same codebase and migrations.

---

## Option A: Serverless Cloud Stack (Vercel + Neon + Clerk)

### 1. Architecture

Deploy `apps/api` and `apps/web` as two **independent** Vercel projects pointing at the same Git repository to preserve `ADR-001` separation:

| Vercel Project  | Root Directory | Node Version | Backing Services                                                                      |
| --------------- | -------------- | ------------ | ------------------------------------------------------------------------------------- |
| `turntable-api` | `apps/api`     | `24.x`       | Neon PostgreSQL (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`), Clerk OIDC JWKS            |
| `turntable-web` | `apps/web`     | `24.x`       | Clerk Auth (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`), `turntable-api` |

### 2. Required Environment Variables

**`turntable-api` (Production):**

| Variable                        | Example / Notes                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `APP_ENV`                       | `production`                                                                         |
| `LOG_LEVEL`                     | `info`                                                                               |
| `DATABASE_URL`                  | Pooled Neon connection string (`?sslmode=require`)                                   |
| `DATABASE_URL_UNPOOLED`         | Direct Neon connection string (used when running `pnpm db:migrate`)                  |
| `REDIS_URL`                     | Redis URL, or `disabled` when running API-only without `apps/worker`                 |
| `AUTH_MODE`                     | `oidc`                                                                               |
| `OIDC_ISSUER_URL`               | Clerk issuer URL (e.g., `https://<your-clerk-domain>`)                               |
| `OIDC_AUDIENCE`                 | `*` (for default Clerk session tokens) or your explicit JWT template audience        |
| `CLERK_SECRET_KEY`              | Clerk secret key (used for profile hydration & email invitations)                    |
| `INVITATION_TOKEN_SECRET`       | 32+ random characters (keep stable; rotating invalidates pending invite links)       |
| `CORS_ORIGINS`                  | `https://<your-web-domain>`                                                          |
| `WEB_APP_URL`                   | `https://<your-web-domain>` (used in outbound invitation email links)                |
| `RESEND_API_KEY` / `EMAIL_FROM` | Optional — configure both to send custom-domain branded invitation emails via Resend |

**`turntable-web` (Production):**

| Variable                            | Example / Notes             |
| ----------------------------------- | --------------------------- |
| `APP_ENV`                           | `production`                |
| `AUTH_MODE`                         | `oidc`                      |
| `API_BASE_URL`                      | `https://<your-api-domain>` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key       |
| `CLERK_SECRET_KEY`                  | Clerk secret key            |

> Never set `DEV_AUTH_SECRET` in `production` — development login is strictly for `local`, `test`, or isolated `preview` environments.

### 3. Applying Database Migrations

Always run Prisma migrations against the **unpooled** PostgreSQL connection string **before** promoting a new API build that reads new columns:

```bash
DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:migrate
```

### 4. Deploying from the Monorepo Root (CLI)

Because `apps/api` and `apps/web` share workspace packages (`packages/*`) and root `pnpm-lock.yaml`, run Vercel CLI deployments from the repository root using each project's `.vercel` link (or connect both projects directly to GitHub with their respective Root Directories in the Vercel Dashboard).

---

## Option B: Self-Hosted Container Stack (Docker + Keycloak + Redis)

1. **Build production images** from the repository root:
   ```bash
   docker build -f apps/api/Dockerfile -t turntable-api:latest .
   docker build -f apps/worker/Dockerfile -t turntable-worker:latest .
   ```
2. **Provision external stateful dependencies:**
   - PostgreSQL 18 (dedicated database + automated backups)
   - Redis 7+ (persistence optional; transient queues only)
   - Production HTTPS Keycloak (`docs/runbooks/keycloak.md`) or another OIDC provider
3. **Run migrations** in an init job before rolling out API/worker containers:
   ```bash
   pnpm db:migrate
   ```
4. **Configure health probes:**
   - Liveness: `GET /health/live` → `200 OK`
   - Readiness: `GET /health/ready` → `200 OK` (checks PostgreSQL connectivity, applied migrations, and Redis when enabled)
5. **Run `apps/web`** (`pnpm --filter @turntable/web build && pnpm --filter @turntable/web start`) behind TLS with `API_BASE_URL`, `OIDC_ISSUER_URL`, `OIDC_AUDIENCE`, `OIDC_SMOKE_CLIENT_ID`, `KEYCLOAK_WEB_CLIENT_SECRET`, and `OIDC_SMOKE_REDIRECT_URI` configured.

---

## Post-Deploy Verification Checklist

1. `GET https://<api-domain>/health/ready` returns `200` with `database: "up"` and `migrations: "up"`.
2. `GET https://<api-domain>/v1/me` without a bearer token returns `401 AUTH_REQUIRED`.
3. `GET https://<web-domain>/api/auth/session` returns `dev_login_enabled: false` and `personas: []`.
4. `POST https://<web-domain>/api/auth/dev-login` returns `403`.
5. `GET https://<web-domain>/manifest.webmanifest` and `/sw.js` return `200`.
6. Sign in with Google or Email, create or open a household, update a profile avatar on `/profile`, and send a test email invitation on `/household`.

## Rollback Guidance

- **Application rollback:** Re-alias the previous Vercel deployment or roll back container image tags (`apps/api`, `apps/web`, `apps/worker`).
- **Database migrations:** Follow expand-and-contract (additive migrations first, drop deprecated columns only in a later release) so application rollbacks remain schema-compatible without destructive down-migrations.
