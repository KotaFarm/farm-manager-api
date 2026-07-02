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

## Endpoints (MVP)

| Method | Path               | Auth | Purpose                          |
|--------|--------------------|------|----------------------------------|
| GET    | `/v1/health`       | no   | uptime check                     |
| POST   | `/v1/auth/login-event` | yes | record the current user's login |
| GET    | `/v1/auth/me`      | yes  | current profile + recent logins  |

Interactive API docs (Swagger) at `/docs` when running.

## Run locally

```bash
cp .env.example .env          # then fill in SUPABASE_JWT_SECRET
docker compose up -d          # local Postgres
npm install
npm run prisma:migrate        # create tables
npm run prisma:seed           # seed the Kovana farm
npm run start:dev             # http://localhost:3000  (docs at /docs)
```

## Auth model

The frontend logs the user in with Google via Supabase and receives a JWT.
Every protected request carries that token; `JwtAuthGuard` verifies it with the
Supabase **JWT Secret** (Project Settings → API → JWT Secret). The frontend owns
no business logic — it just calls the API.

## Roles / authorization

Deferred by design. `farm_memberships.role` is reserved for it. When added, a
role guard + service-level checks enforce admin vs supervisor **in the app**,
never in the database.

## Deploy

Build the Docker image and run it anywhere (Railway recommended to start).
Set the same env vars as `.env.example` in the host's dashboard.
