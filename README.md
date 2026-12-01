# farm-manager-api

Backend API for farm management — **authentication + business logic**. The
database is **storage only** (plain tables, no procedures, no triggers). Multi-
tenant ready: all data belongs to a `farm`.

Stack: **NestJS (Fastify) · Prisma · PostgreSQL · Supabase Auth (Google) · TypeScript**

> Full design rationale lives in the website repo at `docs/backend-architecture.md`.

## Architecture

The frontend logs the user in with Google (via Supabase) and gets a JWT. Every
protected request carries that token to the API, which verifies it and runs all
business logic. Requests flow **controller → service → repository**; the database
holds no logic.

```mermaid
flowchart TD
    subgraph Client["Browser · static site"]
      FE["Login + Account pages<br/>(Supabase JS — login only)"]
    end

    SA["Supabase Auth<br/>Google OAuth · issues JWT"]

    subgraph API["Backend API — NestJS (Fastify) · TypeScript"]
      direction TB
      C["1 · HTTP layer<br/>controllers · JwtAuthGuard · validation"]
      S["2 · Service layer<br/>ALL business logic"]
      R["3 · Repository layer<br/>data access only"]
      C --> S --> R
    end

    DB[("PostgreSQL<br/>plain tables + constraints<br/>NO procedures · NO triggers")]

    FE -- "login" --> SA
    SA -- "JWT" --> FE
    FE -- "API call + Bearer JWT" --> C
    R -- "Prisma · parameterized SQL" --> DB
```

Dependencies point downward only: controllers hold no logic, repositories hold no
rules, the database holds no logic at all. Adding a feature = adding a module
under `src/modules/` with the same three layers.

## Worker app

The phone app farm workers use (Android, iPhone and web, built with Expo)
lives in [`worker-app/`](worker-app/README.md). It has its own package.json,
tests and CI workflow, and only talks to this API over HTTP.

## Endpoints

All paths are under `/v1`. Swagger docs at `/docs` when running.

| Method | Path | Who | Purpose |
|--------|------|-----|---------|
| GET | `/health` | anyone | uptime check |
| POST | `/auth/login-event` | member | record the current user's login |
| GET | `/auth/me` | member | current profile + recent logins |
| GET | `/farms` | member | my farms (for the farm switcher) |
| GET | `/crops` | member | crop master list |
| POST, GET | `/harvests` | member | add / list harvests |
| GET | `/public/farms/:slug/harvests` | anyone | public harvest feed |
| **Workers** | | | |
| POST | `/worker-auth/device` | anyone | farm join code → farm name + workers to pick from |
| POST | `/worker-auth/login` | anyone | join code + worker + PIN → worker token |
| GET | `/worker-auth/me` | worker, member | who this token is |
| GET, POST | `/workers` | admin | list / add workers (name + PIN) |
| PATCH | `/workers/:id` | admin | rename, reset PIN, deactivate (logs them out) |
| POST | `/workers/join-code` | admin | new join code for setting up phones (shown once) |
| **Work log** | | | |
| GET | `/zones`, `/activity-types` | worker, member | pick-lists (`?includeInactive=true`) |
| POST, PATCH | `/zones`, `/activity-types` | admin, supervisor | edit pick-lists |
| POST | `/activities` | worker, member | record work: `description` and/or `lines` |
| GET | `/activities` | worker, member | recent entries (workers see only their own) |
| GET | `/activities/export.csv` | admin, supervisor | spreadsheet, one row per line |
| GET | `/reports/labour?groupBy=` | admin, supervisor | labour-hours by `zone`, `crop`, `activityType`, `worker`, `month` |
| POST | `/uploads/photo` | worker, member | signed URL to upload a photo to Supabase Storage |

**Members** log in with Google (Supabase JWT). **Workers** have no email: a
farm phone is set up once with the farm's join code, then each worker taps
their name and types a 4–6 digit PIN. Five wrong PINs lock that worker for
15 minutes. Changing a PIN or deactivating a worker logs them out everywhere.

### Recording work

```jsonc
POST /v1/activities
{
  "activityDate": "2026-11-29",
  "clientId": "phone-made-uuid",      // optional: makes offline retries safe
  "description": "Okra weeds done",    // optional if there are lines
  "lines": [                           // what, where, how many people, hours each
    { "activityTypeId": "2", "zoneId": "7", "workerCount": 2, "hoursEach": 3 }
  ],
  "photos": [{ "url": "https://…/farm-photos/…jpg", "source": "SUPABASE" }],
  "latitude": 25.18, "longitude": 75.83
}
```

Labour-hours = `workerCount × hoursEach`. The web app's existing Activities
tab (`description` + `photos`) keeps working unchanged.

## Run locally

```bash
cp .env.example .env          # then fill in SUPABASE_JWT_SECRET + WORKER_JWT_SECRET
docker compose up -d          # local Postgres
npm install
npm run prisma:migrate        # create tables
npm run prisma:seed           # seed the Kovana farm, zones, activity types
npm run start:dev             # http://localhost:3000  (docs at /docs)
```

## Auth model

The frontend logs the user in with Google via Supabase and receives a JWT.
Every protected request carries that token; `JwtAuthGuard` verifies it with the
Supabase **JWT Secret** (Project Settings → API → JWT Secret). The frontend owns
no business logic — it just calls the API.

## Roles / authorization

Roles are enforced **in the app**, never in the database. Members have
`farm_memberships.role` (`admin` or `supervisor`); PIN-logged-in workers have
the role `worker`. Endpoints used by both go through `FarmAccessGuard`
(`src/modules/access`), which authenticates either kind of token, fixes the
farm, and checks `@Roles(...)`.

## Deploy (Vercel)

Vercel runs NestJS with zero configuration (`src/main.ts` is the entry).

1. **Supabase**: create a public Storage bucket `farm-photos`.
2. **Migrate** the database with the **direct** connection string (port 5432):
   ```bash
   DATABASE_URL="postgresql://…:5432/postgres" npm run prisma:deploy
   DATABASE_URL="postgresql://…:5432/postgres" npm run prisma:seed   # zones + activity types
   ```
3. **Vercel** → New Project → import this repo. Environment variables:
   - `DATABASE_URL` — Supabase **pooled** string (port 6543) + `?pgbouncer=true&connection_limit=1`
   - `SUPABASE_URL`, `SUPABASE_JWT_AUD=authenticated`
   - `WORKER_JWT_SECRET` (`openssl rand -base64 48`)
   - `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=farm-photos`
   - `CORS_ORIGIN` — your website + the worker app's web address
4. Open `/v1/health`, then as admin: `POST /v1/workers/join-code` and add workers.

The Docker image (`Dockerfile`) still works for any other host.

## Tests

```bash
npm test            # unit tests
npm run test:cov    # + coverage; fails below 100% lines/branches/functions
npm run typecheck
```

Unit tests live in `test/unit`, use no database, and mock Prisma. CI
(`.github/workflows/ci.yml`) runs typecheck, build and coverage on every push.
