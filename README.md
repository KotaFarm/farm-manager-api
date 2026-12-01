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
| GET | `/health/ready` | anyone | checks the database too (503 if unreachable); deploys smoke-test it |
| POST | `/auth/login-event` | member | record the current user's login |
| GET | `/auth/me` | member | current profile + recent logins |
| GET | `/farms` | member | my farms with my role and permissions (for the farm switcher and hiding screens) |
| GET | `/crops` | worker, member | crops with Hindi names (harvest crop tiles) |
| POST, GET | `/harvests` | add: `harvests`; list: `harvests` or `reports` | add a harvest (offline-safe `clientId`) / list (workers see their own) |
| PATCH, DELETE | `/harvests/:id` | `entries.edit` | fix or delete a harvest |
| GET | `/harvests/export.csv` | `reports` | harvest spreadsheet |
| GET | `/reports/harvest?groupBy=crop\|month\|grade\|worker` | `reports` | kilograms by group |
| GET | `/public/farms/:slug/harvests` | anyone | public harvest feed |
| **Sales** | | | |
| POST, GET | `/sales` | `sales` (list also `reports`) | add a sale (crop, kg, ₹, customer; offline-safe `clientId`) / list |
| PATCH, DELETE | `/sales/:id` | `sales` | fix or delete a sale |
| GET | `/reports/sales?groupBy=crop\|month\|customer` | `reports` | rupees and kilograms by group |
| GET, POST | `/customers` | `sales` | buyers A–Z (`?all=true` includes turned-off) / add one |
| PATCH | `/customers/:id` | `sales` | rename, change phone or place, turn off |
| **Plantings and trees** | | | |
| POST, GET | `/plantings` | add: `plantings`; list: `plantings` or `reports` | add a planting (crop, zone, method, seed/saplings, photos; offline-safe) / list (workers see their own) |
| PATCH, DELETE | `/plantings/:id` | `entries.edit` | fix, mark finished, or delete |
| GET | `/trees` | `plantings`, `reports` or `setup.manage` | tagged trees with health and last check date |
| POST | `/trees` | `setup.manage` | tag a tree (e.g. S-048; offline-safe with `clientId`) |
| PATCH | `/trees/:id` | `setup.manage` | change tag, species, zone, health |
| GET, POST | `/trees/:id/checks` | add: `plantings`; list: `plantings` or `reports` | a tree's checks / add one (photos, notes, health; offline-safe) |
| GET | `/records` | `sales` or `plantings` | one-trip copy for the phone: sales, customers, plantings, trees, tree checks, crops, zones (sections you can't see come back empty) |
| **Workers** | | | |
| POST | `/worker-auth/device` | anyone | farm join code → farm name + workers to pick from |
| POST | `/worker-auth/login` | anyone | join code + worker + PIN → worker token |
| GET | `/worker-auth/me` | worker, member | who this token is |
| GET, POST | `/workers` | `staff.manage` | list / add workers (name + PIN + optional `permissions`) |
| PATCH | `/workers/:id` | `staff.manage` | rename, reset PIN, deactivate (logs them out) |
| GET | `/workers/join-code` | `staff.manage` | the farm code phones are set up with (`code` null if none yet) |
| POST | `/workers/join-code` | `farmCode.reset` | replace the farm code (the old one stops working) |
| **Work log** | | | |
| GET | `/zones`, `/activity-types` | worker, member | pick-lists (`?includeInactive=true`) |
| POST, PATCH | `/zones`, `/activity-types` | `setup.manage` | edit pick-lists |
| POST | `/activities` | `work` | record work: `description` and/or `lines` |
| GET | `/activities` | `work` or `reports` | recent entries (workers see only their own) |
| GET | `/activities/export.csv` | `reports` | spreadsheet, one row per line |
| GET | `/reports/labour?groupBy=` | `reports` | labour-hours by `zone`, `crop`, `activityType`, `worker`, `month` |
| POST | `/uploads/photo` | worker, member | signed URL to upload a photo to Supabase Storage |
| **People (Google sign-in)** | | | |
| GET | `/people` | `people.manage` | Admins and Managers with their permissions, unused invites, the permission list and role presets |
| POST | `/people/invites` | `people.manage` | invite a Google email to this farm with a role and optional tick boxes |
| PATCH, DELETE | `/people/invites/:id` | `people.manage` | change or cancel an invite |
| PATCH, DELETE | `/people/:id` | `people.manage` | change a person's role and tick boxes / remove their access (never your own `people.manage`) |

**Who can do what.** One permission per feature. Each person starts from a
role preset and the Admin ticks or unticks permissions per person
(`src/common/auth/permissions.ts`); the app shows a feature only to people
who have it:

| Permission | Admin | Manager | Employee (PIN) |
|---|---|---|---|
| `work` (see and record work entries) | | ✓ | ✓ own only |
| `harvests` | | ✓ | can be ticked, own only |
| `plantings` (plantings, tree checks) | | ✓ | can be ticked, own only |
| `sales` (sales, customers) | | ✓ | |
| `reports` (reports, CSV, sales money, read-only entries) | ✓ | ✓ | |
| `entries.edit` (fix/delete anyone's) | | ✓ | |
| `staff.manage` (workers, PINs, their tick boxes, farm code) | ✓ | ✓ | |
| `farmCode.reset` | ✓ | | |
| `people.manage` (invite Admins/Managers, their tick boxes) | ✓ | | |
| `setup.manage` (zones, activity types, trees) | ✓ | ✓ | |

"✓" is the preset. Employees can only get `work`, `harvests` and
`plantings`. The owner is an Admin with every box ticked.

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

Permissions are enforced **in the API**, never in the database. Members have
`farm_memberships.role` (`admin` or `manager`; old rows say `supervisor`,
read as manager) and an optional `permissions` list (NULL = role preset);
PIN-logged-in workers have the role `worker` and the Employee preset.
Endpoints go through `FarmAccessGuard` (`src/modules/access`), which
authenticates either kind of token, fixes the farm, works out the caller's
permissions and checks `@Can(...)`.

## Deploy (Vercel)

Step-by-step in [DEPLOY.md](DEPLOY.md): Supabase, the database migration,
adding workers (`npm run worker:add`), and two Vercel projects from this
repo (the API at the root, the worker app in `worker-app/`).

The Docker image (`Dockerfile`) still works for any other host.

## Tests

```bash
npm test            # unit tests
npm run test:cov    # + coverage; fails below 100% lines/branches/functions
npm run typecheck
```

Unit tests live in `test/unit`, use no database, and mock Prisma. CI
(`.github/workflows/ci.yml`) runs typecheck, build and coverage on every push.
