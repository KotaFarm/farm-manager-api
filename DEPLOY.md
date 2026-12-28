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
   | `ANTHROPIC_API_KEY` | optional: turns on the weekly farm health report (console.anthropic.com → API keys) |
   | `FARM_HEALTH_FARMS` | optional: `kovana` (farms that get the report) |
   | `CRON_SECRET` | optional: a long random string; Vercel Cron sends it to `/v1/cron/farm-health` (and `/farm-review`, `/weekly-cheer`, `/photo-labels`) |
   | `FARM_HEALTH_MONTHLY_USD` | optional: monthly spend cap in USD (default `2`) |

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

1. Tap **Sign in with PIN** (Kovana needs no farm code; another farm: press
   and hold "Tap your name" and enter its farm code).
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

Later pushes to `main` reach Vercel only through GitHub Actions: Vercel's
own Git deploys are switched off in `vercel.json` (`"git"`), so they also
work with a private repo on Vercel's free Hobby plan. Turn them on with
Part 2 below (the phone setup at its top takes 5 minutes).

---

# Part 2: Automatic, safe deploys from GitHub

Do this after Part 1 works. Until you finish the phone setup below,
nothing deploys: GitHub only runs the tests.

## Phone setup (5 minutes, no laptop needed)

1. **Make a Vercel token.** Open
   <https://vercel.com/account/settings/tokens> → **Create Token**. Name
   `github-deploy`, **Scope**: the account or team that owns the
   `kovana-farm-api` and `kovana-farm-app` projects, **Expiration**: No
   expiration (the weekly "Renewals" check warns before a dated one runs
   out; `docs/RENEWALS.md`). Tap **Create** and copy it:
   Vercel shows it only once.
2. **Save it in GitHub.** Open
   <https://github.com/KotaFarm/farm-manager-api/settings/secrets/actions/new>
   (on a phone, use the browser's "Desktop site" if the page doesn't load).
   Name `VERCEL_TOKEN`, Secret: paste the token → **Add secret**.
3. **Switch the pipeline on.** Open
   <https://github.com/KotaFarm/farm-manager-api/settings/variables/actions/new>.
   Name `DEPLOY_PIPELINE`, Value `on` → **Add variable**.
4. **Try it.** Open
   <https://github.com/KotaFarm/farm-manager-api/actions/workflows/deploy.yml>
   → **Run workflow** → **Run workflow**. Tap the run and wait for green
   (about 10 minutes). It finds both projects by name from the token: no
   ids to copy.

That's all for production and previews: every push to `main` deploys the
API and the app (tests → backup → migrate → API → app, each smoke-tested
and rolled back if the live address fails), and every pull request gets a
preview of both (PR → **Checks** → **Preview** → **Summary** has the links).

The repo can be made private once a run of step 4 is green: GitHub
Actions deploys don't depend on Vercel's Git connection.

Already set from the AppSheet import and kept: `PROD_MIGRATION_DATABASE_URL`.
Optional: `BACKUP_PASSPHRASE` (D below); without it the pre-deploy
database backup is skipped with a warning. The steps A–E below add a
staging copy that production waits for; skip them until you want it.

## What the pipeline does

On every push to `main`, GitHub Actions (`.github/workflows/deploy.yml`):

1. **Tests**: both packages' `npm run check`, plus migration checks on a
   throwaway Postgres: every migration applies, matches `schema.prisma`, only
   adds things (no drops, renames or type changes), and old migrations were
   not edited.
2. **Staging** (only once `STAGING_API_URL` is set): migrates and seeds
   the staging database, then deploys the staging API and app.
3. **Production**, only if the tests (and staging, when there is one) passed: backs up the database (kept 7
   days under the run's **Artifacts**), migrates, then deploys the API and app.

Each deploy is uploaded without taking the live address, smoke-tested
(`scripts/ci/smoke.mjs`: database reachable, docs load, login required, app
has the right API address, CORS), and only then made live. If the live
address fails its smoke test afterwards, the previous version is put back
automatically. A failure at any step stops everything after it.

Pull requests labelled `preview` (opt-in, to save deployments): `.github/workflows/preview.yml` builds the changed
project(s) with their Vercel **Preview** environment variables and uploads
them as previews (no migrations). Vercel's Hobby plan allows 100
deployments a day; past that, Vercel refuses uploads ("Resource is
limited"). The run then shows a yellow warning instead of failing, and
nothing changes on the live site. Deploy also runs every day at 02:30 UTC
and deploys whatever is still waiting; to deploy sooner, Actions → Deploy →
Run workflow (always deploys both).
To save deployments, a push only re-deploys the project(s) whose files
changed since what is live (`scripts/ci/needs-deploy.mjs`). Not run for forks or Dependabot, which get no
secrets.

## A. Staging database (Supabase, 10 min, optional)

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
   `kovana-farm-api-staging` and `kovana-farm-app-staging` (other names
   need the project-id variables in D), using the **staging** Supabase
   values and a **different** `WORKER_JWT_SECRET`.
2. In each staging project: **Settings → Git → Disconnect**. Only the
   pipeline deploys staging.

## C. Ids and keys from Vercel (usually nothing to do)

The workflows find the account and project ids from `VERCEL_TOKEN`
(`scripts/ci/vercel-project.mjs`), and use (or make) each project's
**Protection Bypass for Automation** so smoke tests can open a new version
before it goes live. Set the ids or bypass secrets in D only to override
that, e.g. when the token sees two projects with the same name.

## D. Put them in GitHub (10 min)

GitHub → repo → **Settings → Secrets and variables → Actions**.

**Secrets** tab (hidden values):

| Name | Value |
|------|-------|
| `VERCEL_TOKEN` | the token from the phone setup |
| `STAGING_MIGRATION_DATABASE_URL` | staging Session pooler string |
| `PROD_MIGRATION_DATABASE_URL` | production Session pooler string |
| `STAGING_VERCEL_BYPASS_API`, `STAGING_VERCEL_BYPASS_APP` | bypass secrets (optional, found by default) |
| `PROD_VERCEL_BYPASS_API`, `PROD_VERCEL_BYPASS_APP` | bypass secrets (optional, found by default) |
| `BACKUP_PASSPHRASE` | a long random passphrase (`openssl rand -base64 32`), kept in your password manager too. Encrypts the production backup: this repo is public and anyone signed in to GitHub can download its run artifacts. Without it no backup is kept. |

**Variables** tab (not secret):

| Name | Value |
|------|-------|
| `STAGING_API_URL`, `STAGING_APP_URL` | staging addresses, `https://…`, no trailing slash. Setting `STAGING_API_URL` turns staging on |
| `VERCEL_ORG_ID` | optional: Team / account id (default: Kovana's team, set in the workflows) |
| `STAGING_VERCEL_API_PROJECT_ID`, `STAGING_VERCEL_APP_PROJECT_ID` | optional: staging project names or ids (default `kovana-farm-api-staging`, `kovana-farm-app-staging`) |
| `PROD_VERCEL_API_PROJECT_ID`, `PROD_VERCEL_APP_PROJECT_ID` | optional: production project names or ids (default: the ids of `kovana-farm-api` and `kovana-farm-app`, set in the workflows) |
| `PROD_API_URL`, `PROD_APP_URL` | optional: production addresses (default `https://kovana-farm-api.vercel.app`, `https://kovana-farm-app.vercel.app`) |
| `PG_MAJOR` | optional; Postgres major version for backups (default `17`; Supabase shows it under **Settings → Infrastructure**) |

## E. Switch it on

Same as the phone setup: `DEPLOY_PIPELINE` = `on`, then **Actions →
Deploy → Run workflow**. Vercel's own Git deploys are already off
(`"git": { "deploymentEnabled": false }` in both `vercel.json` files), so
only the pipeline deploys.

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
