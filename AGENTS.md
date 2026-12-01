# AGENTS.md — farm-manager-api

Guide for AI coding agents (Claude Code, Codex, Cursor…) and new developers.
Read this before changing anything. `CLAUDE.md` imports this file.

## What this is

Farm management for Kovana Natural Farm, built to be sold to other farms.
Workers record daily work on phones; owners analyse labour and harvests.

| Part | Where | Stack |
|------|-------|-------|
| API (this package, repo root) | `src/`, `prisma/`, `test/` | NestJS 10 + Fastify, Prisma 5, PostgreSQL (Supabase), TypeScript |
| Worker app | `worker-app/` | Expo SDK 58 (React Native), separate package — see `worker-app/AGENTS.md` |

The two only talk over HTTP (`/v1/...`). Never import across them.

## Commands (run from the repo root)

```bash
npm run check        # typecheck + build + unit tests with coverage. Run before every commit.
npm test             # unit tests only (fast)
npm run test:cov     # fails below 100% lines/branches/functions/statements
npx prisma migrate dev --name <change>   # after editing prisma/schema.prisma (needs a local DB)
npm run worker:add -- --name <n> --pin <pin>   # add a worker / print the farm code
```

Local database: `docker compose up -d` (or any Postgres), `cp .env.example .env`,
`npm run prisma:deploy && npm run prisma:seed`, `npm run start:dev`. Docs at
`http://localhost:3000/docs`. A test token: `node scripts/dev-token.mjs <uuid> <email>`.

## Architecture rules (do not break)

1. **Database = storage only.** No triggers, functions, RLS policies or
   defaults that encode business rules. All rules live in services.
2. **Layers:** controller (HTTP, validation, guards) → service (rules) →
   repository (Prisma calls only, no rules). Controllers never touch Prisma.
3. **Every farm-scoped endpoint uses `FarmAccessGuard`**
   (`src/modules/access`) and reads the farm with `@CurrentFarm()`. Never take
   a farm id from the body. Every query filters by `farmId`. Ids sent by a
   client (zone, activity type…) must be checked to belong to that farm.
4. **Two kinds of caller:** members (Google/Supabase JWT, roles `admin`,
   `supervisor`) and workers (PIN login, API-issued JWT, role `worker`).
   Restrict with `@Roles(...)`. Workers only ever see their own entries.
5. **Ids are BigInt** in the database and strings in JSON (`main.ts` patches
   `BigInt.prototype.toJSON`). Accept ids as digit strings (`ID_PATTERN`,
   `IdString()`, `IdParamPipe` in `src/common/utils`).
6. **Validate every input** with class-validator DTOs. The global
   ValidationPipe uses `whitelist: true`, so undecorated fields are dropped.
7. **Swagger is generated** from DTOs by the `@nestjs/swagger` plugin
   (`nest-cli.json`). A JSDoc comment on a DTO field becomes its description.
8. **Migrations are additive.** Never edit a migration that's in
   `prisma/migrations/`; add a new one. Don't add columns to existing tables
   that old code reads unless the migration ships first.
9. **Offline-safe writes:** creates that phones send carry a `clientId`;
   retries must return the existing row, never duplicate (see
   `ActivitiesService.create`).

## Security rules

- Never commit secrets. Real values live in `.env` (git-ignored) and Vercel.
- Don't weaken worker auth: PINs are scrypt-hashed (`src/common/auth/secrets.ts`),
  5 wrong PINs lock for 15 minutes, `tokenVersion` revokes old tokens. Join
  codes are looked up by hash; the readable code is also kept (owner's
  choice, so the Workers screen can show it) and only Admins/Managers can read it.
- The service-role key stays on the server; phones get signed upload URLs.
- CSV output goes through `csvCell` (defuses spreadsheet formulas).

## Adding an endpoint (checklist)

1. DTO in `src/modules/<feature>/dto/` with class-validator decorators and
   a JSDoc comment per non-obvious field.
2. Repository method (Prisma only) → service method (rules, errors as Nest
   exceptions) → controller with `@UseGuards(FarmAccessGuard)` and `@Roles`.
3. New module? Import `AccessModule` and add the module to `app.module.ts`.
4. Tests in `test/unit/<feature>/` (see below). Keep coverage at 100%.
5. Add a row to the endpoint table in `README.md`.
6. `npm run check`.

## Tests

- Vitest, in `test/unit/**`, mirroring `src/`. No database: Prisma is mocked.
- Helpers in `test/helpers/`: `mockPrisma()` (every `prisma.model.method`
  is a `vi.fn()`), `httpContext(req)` for guards and decorators, and
  `check(Dto, body)` to run a DTO through real validation.
- Construct classes directly with mocks (`new Service(repoMock)`); Nest DI
  is not used in unit tests.
- Test behaviour that matters (rules, errors, security), not just lines.
- Coverage below 100% fails CI. Exclude nothing to reach it.

## Deploy

`DEPLOY.md`. Two Vercel projects from this repo: the API (root, runs
`dist/main.js` per `vercel.json`) and the worker app (`worker-app/`), plus a
staging copy of each on a staging Supabase project.

- Pull requests: `.github/workflows/ci.yml` (API + migration checks) and
  `worker-app.yml`.
- Push to `main`: `deploy.yml` runs both CI workflows, then `deploy-env.yml`
  for staging, then production (backup → `prisma migrate deploy` → upload →
  `scripts/ci/smoke.mjs` → promote → smoke → auto-rollback). Deploy jobs run
  only when the repo variable `DEPLOY_PIPELINE` is `on`.
- `scripts/ci/check-migrations.mjs` fails CI on non-additive SQL or edits to
  old migrations. Keep `/v1/health/ready` and the smoke checks passing.

## Planned (agreed with the owner)

- **Move all AppSheet data into this system** (app `KotaFarmActivities2025`:
  Daily Work, Harvest, Invoice, Sales, Plantings, Tree Progress, Crops…),
  then retire AppSheet. Write one-off import scripts in `scripts/` like
  `import-harvests.ts`.
- **Roles: Admin, Manager, Employee.** Admin = owner (everything), Manager =
  today's `supervisor`, Employee = today's PIN-login `worker`.

## Known gaps (good next tasks)

- Owner screens in the app: Workers (farm code, add/reset/turn off) is
  done (`worker-app/src/app/workers.tsx`). Labour report and CSV screens
  are still to come.
- `AuthService.recordLogin` adds an invited person to **every** active farm.
  Invites must become per-farm before other farms join.
- The website's `/app/` (kota-farm-website repo) logs in with its own
  cookie, not a Supabase token, so it can't call this API yet.
