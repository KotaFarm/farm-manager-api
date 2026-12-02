# Deploy checklist

Puts the API and the worker app online on Vercel, using your Supabase
database. About 30 minutes. Do the steps in order.

You end up with two addresses from this one repo:

- **API**: `https://<api-project>.vercel.app` (live docs at `/docs`)
- **Worker app**: `https://<app-project>.vercel.app` (open it on a phone)

Keep every key and password out of chat, email and Git. Paste them only
into Supabase, Vercel or your own terminal.

---

## 1. Supabase (5 min)

In your Supabase project:

1. **Project Settings → Database → Connection string**. Copy two strings
   and fill in your database password:
   - **Direct** (port **5432**): used once below, for the migration.
   - **Transaction pooler** (port **6543**): used by Vercel. Add
     `?pgbouncer=true&connection_limit=1` to the end.
2. **Project Settings → API**: note the **Project URL** and the
   **service_role** key (secret).
3. **Storage → New bucket**: name `farm-photos`, leave **Public bucket** unticked
   (photos are private; the API hands out signed links. The "Supabase settings"
   workflow also keeps it private).
4. **Project Settings → API**: also note the **publishable** (or `anon`)
   key. It's public by design; the app uses it for owner Google sign-in.
5. **Authentication → Sign In / Providers → Google**: make sure it's on
   (it already is if you sign in to the website with Google).
6. **Authentication → URL Configuration → Redirect URLs**: add
   - `farmwork://auth-callback` (Android/iPhone app)
   - `https://<your worker app>.vercel.app/auth-callback` (after step 5 below)
   - `http://localhost:8081/auth-callback` (testing on your Mac)

## 2. Database tables (Mac terminal, 3 min)

```bash
git clone https://github.com/KotaFarm/farm-manager-api.git
cd farm-manager-api
npm install

export DATABASE_URL="<DIRECT string, port 5432>"
npm run prisma:deploy      # creates the new tables (safe to re-run)
npm run prisma:seed        # your farm, 6 zones, 8 activity types (safe to re-run)
```

## 3. Workers and the farm code (Mac terminal, 1 min)

Still with `DATABASE_URL` set:

```bash
npm run worker:add -- --name Ramesh --pin 1234
npm run worker:add -- --name Sita --pin 2468
```

The first run prints the **farm code** (for example `K7QX-M2PA`). Running
it again for a name resets that worker's PIN.

Easier, once the app is up (step 6): sign in as owner and use the
**Workers** screen. It always shows the farm code and lets you add workers,
reset PINs and turn workers off. A code made before this screen existed
can't be shown; tap **Make farm code** there once.

## 4. Vercel project 1: the API (5 min)

1. Vercel → **Add New → Project** → import `KotaFarm/farm-manager-api`.
2. Leave **Root Directory** as `./`. Framework should show **NestJS**.
   `vercel.json` in the repo sets the rest, including the function region
   `bom1` (Mumbai), next to the Supabase database. Keep them in the same
   region: each database trip from the US took about 1 second.
3. **Environment Variables**:

   | Name | Value |
   |------|-------|
   | `DATABASE_URL` | the **pooler** string (port 6543 + `?pgbouncer=true&connection_limit=1`) |
   | `SUPABASE_URL` | the Project URL |
   | `SUPABASE_JWT_AUD` | `authenticated` |
   | `WORKER_JWT_SECRET` | a long random string: run `openssl rand -base64 48` on your Mac |
   | `SUPABASE_SERVICE_ROLE_KEY` | the service_role key |
   | `SUPABASE_STORAGE_BUCKET` | `farm-photos` |

4. **Deploy**. Then open `https://<api-project>.vercel.app/v1/health`:
   it should say `{"status":"ok"}`. Live docs are at `/docs`.

## 5. Vercel project 2: the worker app (5 min)

1. Vercel → **Add New → Project** → import **the same repo** again.
2. **Root Directory**: `worker-app`. Framework: **Other**
   (`worker-app/vercel.json` sets the build).
3. **Environment Variables**:

   | Name | Value |
   |------|-------|
   | `EXPO_PUBLIC_API_URL` | the API address from step 4, no trailing slash |
   | `EXPO_PUBLIC_SUPABASE_URL` | the Supabase Project URL (step 1) |
   | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable / anon key (step 1). Never the service_role key |

4. **Deploy**, then open the address on your phone.

## 6. Try it

Owner first: on the setup screen tap **Owner sign in with Google** and use
the Google account that's Admin on Kovana. The **Workers** screen shows the
farm code and lets you add workers.

Then, as a worker (sign out first, or use another phone):

1. Enter the farm code.
2. Tap your name and type your PIN.
3. **Add work** → pick Weeding, Okra Field, 2 people, 3 hours → **Save**.
4. Check it reached the server: open `/docs` on the API, or ask me to build
   the owner dashboard next.

## If something goes wrong

- **App says "No internet connection"**: check `EXPO_PUBLIC_API_URL` in
  project 2 is the API address, then **Redeploy** project 2 (the address is
  built into the app).
- **"Unknown farm code"**: run step 3 again with `--new-code`.
- **API 500 errors**: Vercel → project 1 → **Logs**. A database error usually
  means `DATABASE_URL` is the direct string instead of the pooler one.
- **Photos don't upload**: check the bucket is named
  `farm-photos`, and `SUPABASE_SERVICE_ROLE_KEY` is set. Work still saves
  without the photo.

Every later push to `main` redeploys both projects automatically. To make
that safe (tests, staging and automatic rollback first), do Part 2 below.

---

# Part 2: Automatic, safe deploys (one-time setup, about 40 minutes)

Do this after Part 1 works. Until you finish it, Vercel keeps deploying
every push on its own and GitHub only runs the tests.

## What the pipeline does

On every push to `main`, GitHub Actions (`.github/workflows/deploy.yml`):

1. **Tests**: both packages' `npm run check`, plus migration checks on a
   throwaway Postgres: every migration applies, matches `schema.prisma`, only
   adds things (no drops, renames or type changes), and old migrations were
   not edited.
2. **Staging**: migrates and seeds the staging database, then deploys the
   staging API and app.
3. **Production**, only if staging passed: backs up the database (kept 7
   days under the run's **Artifacts**), migrates, then deploys the API and app.

Each deploy is uploaded without taking the live address, smoke-tested
(`scripts/ci/smoke.mjs`: database reachable, docs load, login required, app
has the right API address, CORS), and only then made live. If the live
address fails its smoke test afterwards, the previous version is put back
automatically. A failure at any step stops everything after it.

## A. Staging database (Supabase, 10 min)

1. Supabase → **New project** `kovana-staging`, region Mumbai. (Free plan
   allows two free projects.)
2. Repeat Part 1, step 1 for it: bucket `farm-photos` (private), Google
   provider on (same Google client; add this project's callback URL in
   Google Cloud → Credentials), and redirect URLs for the staging app.
3. For **both** projects, copy the **Session pooler** string: Supabase →
   **Connect** → **Session pooler** (host `…pooler.supabase.com`, port
   **5432**). GitHub can't reach the "Direct" address (it's IPv6-only).

## B. Staging Vercel projects (10 min)

1. Make two more Vercel projects exactly like Part 1, steps 4 and 5, named
   e.g. `kovana-api-staging` and `kovana-app-staging`, using the **staging**
   Supabase values and a **different** `WORKER_JWT_SECRET`.
2. In each staging project: **Settings → Git → Disconnect**. Only the
   pipeline deploys staging.

## C. Collect IDs and keys from Vercel (5 min)

- **Team ID**: Vercel → Team **Settings → General** (starts `team_`).
- **Project ID** of all four projects: project **Settings → General**.
- **Token**: Vercel → **Account Settings → Tokens → Create**, name
  `github-deploy`, scope your team.
- **Bypass secrets** (only if Deployment Protection is on): in each project,
  **Settings → Deployment Protection → Protection Bypass for Automation →
  Add**. It lets the smoke tests open a new version before it goes live.

## D. Put them in GitHub (10 min)

GitHub → repo → **Settings → Secrets and variables → Actions**.

**Secrets** tab (hidden values):

| Name | Value |
|------|-------|
| `VERCEL_TOKEN` | the token from C |
| `STAGING_MIGRATION_DATABASE_URL` | staging Session pooler string |
| `PROD_MIGRATION_DATABASE_URL` | production Session pooler string |
| `STAGING_VERCEL_BYPASS_API`, `STAGING_VERCEL_BYPASS_APP` | bypass secrets (optional) |
| `PROD_VERCEL_BYPASS_API`, `PROD_VERCEL_BYPASS_APP` | bypass secrets (optional) |
| `BACKUP_PASSPHRASE` | a long random passphrase (`openssl rand -base64 32`), kept in your password manager too. Encrypts the production backup: this repo is public and anyone signed in to GitHub can download its run artifacts. Without it no backup is kept. |

**Variables** tab (not secret):

| Name | Value |
|------|-------|
| `VERCEL_ORG_ID` | the Team ID |
| `STAGING_VERCEL_API_PROJECT_ID`, `STAGING_VERCEL_APP_PROJECT_ID` | staging project IDs |
| `PROD_VERCEL_API_PROJECT_ID`, `PROD_VERCEL_APP_PROJECT_ID` | production project IDs |
| `STAGING_API_URL`, `STAGING_APP_URL` | staging addresses, `https://…`, no trailing slash |
| `PROD_API_URL`, `PROD_APP_URL` | production addresses, same format |
| `PG_MAJOR` | optional; Postgres major version for backups (default `17`; Supabase shows it under **Settings → Infrastructure**) |

## E. Switch it on (2 min)

1. Add the variable `DEPLOY_PIPELINE` = `on`.
2. Stop Vercel's own automatic deploys of `main`, so only the tested
   pipeline deploys production: add `"git": { "deploymentEnabled": { "main": false } }`
   to both `vercel.json` and `worker-app/vercel.json` (Claude can do this
   for you) and push.
3. GitHub → **Actions → Deploy → Run workflow** and watch it go green.

## When something goes wrong

- **A red Deploy run**: open it; the failing step names the problem. Nothing
  after a failed step runs, so production is untouched if staging failed.
- **Roll back by hand**: Vercel → project → **Deployments** → pick the last
  good one → **Instant Rollback**. Safe because migrations only add things.
  The next pipeline run promotes the new version again.
- **Restore the database** (last resort, overwrites data written since the
  backup): download `db-backup-production-<commit>` from the run's
  Artifacts, then on your Mac
  `gpg --decrypt db-backup.dump.gpg > db-backup.dump` (asks for `BACKUP_PASSPHRASE`) and
  `pg_restore --clean --if-exists --no-owner -d "<Session pooler string>" db-backup.dump`.
- **A migration that really must drop or rename** something: plan it with
  Claude. Ship code that no longer uses the column first, then a migration
  with the line `-- allow-destructive: <reason>`.
