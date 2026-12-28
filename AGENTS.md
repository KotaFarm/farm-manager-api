# AGENTS.md — farm-manager-api

Guide for AI coding agents (Claude Code, Codex, Cursor…) and new developers.
Read this before changing anything. `CLAUDE.md` imports this file.

## What this is

Farm management for Kovana Natural Farm, built to be sold to other farms.
Workers record daily work on phones; owners analyse labour and harvests.

| Part | Where | Stack |
|------|-------|-------|
| API (this package, repo root) | `src/`, `prisma/`, `test/` | NestJS 11 + Fastify 5, Prisma 5, PostgreSQL (Supabase), TypeScript |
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
`http://localhost:3000/docs` (local only; hidden on the live API). A test token: `node scripts/dev-token.mjs <uuid> <email>`.

## Live system

| What | Where |
|------|-------|
| Worker app (web) | https://kovana-farm-app.vercel.app (Vercel project `kovana-farm-app`, root `worker-app/`) |
| API | https://kovana-farm-api.vercel.app (Vercel project `kovana-farm-api`); `/docs` is local-only |
| Database + photos | Supabase project `lrwqgicdbyipozuxyako`, region **Mumbai** (ap-south-1), bucket `farm-photos` |
| API function region | **`bom1` (Mumbai)**, set in `vercel.json` and in Vercel → Settings → Functions |

- **Only GitHub Actions deploys to Vercel.** Vercel's own Git deploys are
  off (`"git": { "deploymentEnabled": false }` in both `vercel.json`
  files) so the repo can be private on Vercel's free Hobby plan: `deploy.yml`
  deploys `main` to production and `preview.yml` deploys previews of pull
  requests, both with the Vercel CLI (`vercel pull/build/deploy --prebuilt`)
  and the `VERCEL_TOKEN` secret, once the repo variable `DEPLOY_PIPELINE`
  is `on`. Don't turn Git deploys back on: they'd race the pipeline's
  promote/rollback. Don't use Vercel's Redeploy on an old CLI upload to
  change settings: it keeps that upload's old region.
- The app reaches the API through `EXPO_PUBLIC_API_URL`; the API reaches the
  database through the transaction pooler (port 6543,
  `?pgbouncer=true&connection_limit=1`).

## Sign-in flows

- **Owner / Manager (Google):** the app signs in with Supabase
  (`worker-app/src/lib/owner.tsx`), then calls `POST /v1/auth/login-event`
  **first**: that records the login and turns a pending invite into a farm
  membership. Only after that does it call `GET /v1/farms`. Keep that order,
  or invited people see "no farm". A Google account in no farm that isn't a
  worker either keeps its sign-in and lands on "Set up your farm"
  (`worker-app/src/app/new-farm.tsx`, `POST /v1/farms`).
- **Worker:** tap name → PIN (`/v1/worker-auth/*`), after a farm code
  for every farm but Kovana, which needs none (Gagan, Dec 2026: "the farm
  code is too complicated for them"): `/worker-auth/device|login|code|code-login`
  take `{ farm: "<slug>" }` instead of `joinCode` for farms in
  `WORKER_OPEN_FARMS` (comma-separated, default `kovana`, `-` = none;
  `workerOpenFarms`, `WorkersService.farmFor`); any other slug is 401
  `UNKNOWN_FARM_CODE` without a lookup, and a code wins when both are
  sent. Anyone can then list Kovana's worker names, so on that path
  `deviceSetup` never sends `phoneEnd` (only `sms: true|false`), and
  `/worker-auth/code` needs the worker to type their own `phone`, which
  must be the saved number (400 `TYPE_PHONE` / `WRONG_PHONE`; a wrong
  number still counts against the code limits and can't be used to sign
  in). PIN tries and locks are unchanged. The app opens straight on
  Kovana's names (`worker-app/AGENTS.md`); there is no visible "other
  farm" option (Gagan: no other farm yet), only a press-and-hold on "Tap
  your name" that opens the farm code screen, which App Review's demo farm
  (`demo`) uses. Or Google:
  `POST /v1/worker-auth/google` with the Google token finds the worker by the
  Gmail an owner typed (`workers.email`) or a linked account
  (`workers.auth_user_id`, set by `POST /v1/worker-auth/link-google` after a
  PIN login) and returns the same worker token. Both start on one sign-in
  screen; the app tries owner membership first.
- **Worker: sign-in code by SMS** (Gagan, Dec 2026, for workers who forget
  their PIN; `CodeLoginService`, `src/common/auth/firebase-phone.ts`).
  Google's **Firebase Phone Auth** (project `kovana-1ea88`, Identity
  Platform) texts and checks the code from Google's own sender, so there is
  no DLT registration in India; only India and US numbers are allowed
  (Identity Platform SMS region allowlist). An owner saves a worker's mobile
  number on the Workers screen (`workers.phone`, E.164, `normalizePhone`:
  10 digits = India, US needs +1; unique per farm). Flow: farm code → tap
  name → "Forgot PIN? Get a code by SMS (••••3210)" (Kovana, with no farm
  code: no digits shown, the worker types their number first) →
  `POST /v1/worker-auth/code` counts the request (a `login_codes` row,
  reserved before the limits are checked, dropped when refused) and answers
  the **saved** number (never one typed on the phone) → the app has Firebase
  text it, the worker types the code → `POST /v1/worker-auth/code-login` with
  Firebase's ID token. The API checks the token with Google's keys
  (issuer/audience = `FIREBASE_PROJECT_ID`, `sign_in_provider` phone, typed
  in the last `MAX_CODE_AGE_SECONDS`), that its `phone_number` is that
  worker's saved number, and uses up an open request from the last
  `CODE_MINUTES` (10; first one wins), then answers the same session as a
  PIN login. PIN tries and locks are untouched. Limits per request
  (`code-login.service.ts`): one a minute per worker, 3 an hour, 10 a day,
  50 a farm a day, `SMS_MONTHLY_CODES` (300) a month for all farms.
  `deviceSetup` lists only `phoneEnd` ("••••3210"), never the number.
  Off unless `FIREBASE_PROJECT_ID` is set on the API (503 `SMS_OFF`);
  `/v1/health/ready` says `sms: on|off`. Deploys set it, and the app's
  `EXPO_PUBLIC_FIREBASE_*` (public web-app values), from `deploy.yml`
  (repo variables `FIREBASE_PROJECT_ID` / `FIREBASE_API_KEY` /
  `FIREBASE_APP_ID` win), `preview.yml`, `expo.yml` and `eas.json`.
  Someone could still call Firebase directly with the public key, so the
  defences on Google's side matter: reCAPTCHA (Firebase's web phone sign-in
  needs it), the India/US region allowlist, and a monthly budget alert on
  the Google Cloud billing account (the owner's). The service-account key
  that set this up is the owner's; never commit it (this repo is public).
- **Worker is a role on People & roles** (one Gmail, one role: the app
  opens the owner screens for a member, the worker screens otherwise).
  - Invite as Worker: `POST /v1/workers/invite` (`WorkersService.invite`,
    `team:write`), or `POST /v1/people/invites` with role `worker` (name
    defaults to the start of the email). `assignGmail` never makes a second
    worker for one person: the worker picked (`workerId`) or with the same
    name gets the Gmail, a worker who already has it is returned as is (a
    turned-off one is turned back on), and only otherwise is a new worker
    added, with **no PIN**: a random secret no PIN can match and
    `workers.pin_digits = 0` (`NO_PIN`). A PIN login for such a worker
    answers "No PIN yet…" without counting a try; the Workers screen shows
    "Set PIN" (`hasPin: false`). `/workers/invite` refuses (409) a Gmail
    that is a member or invite on the farm: change their role instead.
  - Change a member or invite to Worker: `PATCH /v1/people/:id` or
    `/v1/people/invites/:id` with role `worker` (`PeopleService`, which
    uses the exported `WorkersService`). The worker is linked or made
    first (named after the profile's name, else the email), then the
    membership and invite are deleted, so a refused worker change leaves
    their access as it was. You can't make yourself a worker.
  - Change a worker back: `PATCH /v1/people/workers/:workerId` with a member
    role turns the worker off (logins end, entries stay, the Gmail stays on
    the turned-off worker so changing back finds the same record). A worker
    who has signed in with Google (`workers.auth_user_id`) becomes a member
    **at once** (`PeopleRepository.addMember`: profile if missing,
    membership, invite deleted, one transaction), so tasks, "View as" and
    every member list find them straight away (Dec 2026 bug: Yogendra,
    made a Manager, was only invited and missing from task people until he
    signed in again). Otherwise their Gmail is invited with the role and
    they become a member at their first sign-in. Changing the role of an
    invite whose Gmail belongs to such a worker does the same
    (`WorkersService.linkedAccount`).
  - Because a Worker's Gmail is never a member, Google sign-in finds the
    worker before the app would ever offer farm setup.
  - **Worker names:** `JwtAuthGuard` reads the Google name from the
    Supabase token (`user_metadata.full_name` / `name`, `googleName`) into
    `AuthUser.name`. At `POST /v1/worker-auth/google` and `/link-google`, a
    worker whose name is still only their Gmail (`nameIsEmail`: the address
    or the part before @) gets that name; a typed name is never replaced,
    and a name another worker has is skipped. Owners rename with
    `PATCH /v1/workers/:id`; a worker renames themselves with
    `PATCH /v1/worker-auth/me` (`renameSelf`, 409 if taken).
  - **Member names:** `POST /v1/auth/login-event` saves the Google name
    into `profiles.full_name` (`AuthRepository.upsertProfile`; a login
    without a name keeps the saved one), so `enteredByLabel` and the labour
    report's `by:` labels show names, not emails.
- **Staying signed in (like any app):** sign in once. Owners: the app opens
  at once with the saved farm and name (`KEYS.ownerFarm`, `KEYS.ownerName`)
  and checks Google behind it; `ownerAccessToken()` throws an offline
  `ApiError` (status 0) when there is no signal to refresh the 1-hour Google
  token, and only a session Supabase really ended signs the owner out. Never
  treat "couldn't refresh" as "signed out". Workers: tokens last 30 days
  (`WORKER_TOKEN_TTL_DAYS`); when less than 25 days are left the app swaps
  it in the background for a fresh one (`POST /v1/worker-auth/renew`,
  `SessionProvider`), so a phone in use never asks for the PIN again. A PIN
  change, turning the worker off or `tokenVersion` still ends it (401).
- **Farm code:** stored hashed for lookup **and** readable (owner's choice)
  so the Workers screen can show it. People with `team:write` or `field:write`
  (Owner, Manager, Admin: they set up workers' phones) can read it, never a
  Viewer (`canSeeFarmCode` in the app);
  `team:write` (Owner, Admin) manages workers and replaces the code.

## Performance rules (the API is serverless and far from phones)

- **The API must run in the same region as the database (Mumbai, `bom1`).**
  With functions in the US each database trip took ~1.1 s: login 3.4 s,
  saving one entry 8.2 s. Never remove `regions` from `vercel.json`.
- **Keep database round trips few.** Independent queries go in one
  `Promise.all` (see `WorkersService.login`, `ActivitiesService.create`);
  never loop over rows issuing a query each. Fetch what a screen needs in
  one request.
- **Add up in the database, never in a loop.** Reports
  (`/reports/labour|harvest|sales`) are one `GROUP BY` query each
  (`labourGroups` / `reportGroups` in the repositories: `$queryRaw` with
  fixed `Prisma.sql` fragments per grouping, never user text), so a report
  costs the same after ten years of entries and never stops counting at a
  cap. Group keys and labels are the API's contract (`zone:<id>|none`,
  `by:<worker or profile id>`, `month:YYYY-MM`…): keep them when changing
  the SQL. Exports walk every row a page at a time (`forEachPage`,
  `EXPORT_PAGE`, `src/common/utils/report-sql.ts`). Lists page with a
  keyset cursor (`PagedListDto`, `pageOf`, `afterCursor` in
  `src/common/utils/query.dto.ts`: `paged=true` → `{ data, nextCursor }`;
  without it the old bare array, so older apps keep working).
  A screen that needs several answers gets one endpoint that composes the
  services (`GET /v1/today` for the owner's Today tab, `GET /v1/records`).
- **Browsers cache what they can.** Preflights are remembered for a day
  (`maxAge` in `main.ts`); every GET answer carries an ETag and
  `private, no-cache` (`src/common/http/etag.ts`), so an unchanged answer is
  a body-less 304. Responses are compressed by Vercel. The worker app's
  hashed files are `immutable` and a service worker opens it offline
  (`worker-app/AGENTS.md`). Measure with Actions → "Tools (run by hand)" → performance
  (`scripts/perf/measure.mjs`: weak 3G open times, offline open, headers).
- **Photos load small copies.** Tiles and strips ask for a 400 px copy,
  the full-screen viewer a 1280 px WebP one (`/v1/photos?…&w=`, see Security
  rules → Farm photos); the Photos grid draws 36 tiles and Field → Work 10
  entries, and more as you scroll (`useDrawMore`): every tile is its own
  request to the API function, so never draw a whole list of photos at
  once. Never show an original photo in a list. Opening a photo must
  feel instant (Gagan, Dec 2026: it took 3-8 s from the US): the viewer
  copy is made ahead of time, cached at Vercel's edge, and phones keep every
  photo they have shown as a file, named by path and size because links
  change weekly; the viewer slides and fetches the next ones ahead
  (`savedPhotos.ts`, `worker-app/AGENTS.md`). Don't make the viewer copy bigger without
  measuring it from the US.
- **Phones never wait on the network to save.** Writes go to the outbox
  first (owner forms wait at most 1.5 s for a quick refusal, then close);
  reads show the saved copy first (`useCatalog`). Location uses the
  phone's recent fix and gives up quickly (`device.ts`).

## Architecture rules (do not break)

0. **API first, thin app (Gagan, Dec 2026).** A new feature is built as
   API endpoints first, then app screens that call them. Business rules live
   in the API's services: who may see or do what, validation that matters
   (required photos, allowed dates, who can be assigned), state changes
   (first "done" wins), ordering and derived flags (e.g. `overdue`, `mine`),
   and notifications. The app only shows what the API answers, gates
   controls with `farmCan` for clarity (the API checks again), keeps
   offline copies and the outbox, and gives form hints; it never decides a
   rule the API doesn't also enforce. When you find a rule only in the app,
   move it to the API in the same change.
1. **Database = storage only.** No triggers, functions, RLS policies or
   defaults that encode business rules. All rules live in services. (Row
   level security is on everywhere with no policies, as a lock only.)
2. **Layers:** controller (HTTP, validation, guards) → service (rules) →
   repository (Prisma calls only, no rules). Controllers never touch Prisma.
3. **Every farm-scoped endpoint uses `FarmAccessGuard`**
   (`src/modules/access`) and reads the farm with `@CurrentFarm()`. Never take
   a farm id from the body. Every query filters by `farmId`. Ids sent by a
   client (zone, activity type…) must be checked to belong to that farm.
   Members say which farm with the `X-Farm-Id` header (`FARM_HEADER` in
   `src/common/http/farm-header.ts` documents it). Without it the member's
   only farm is used; a member of several farms gets 400 `PICK_FARM`
   instead of a guess (`FarmsService.resolveFarmForUser`), so nothing is
   ever saved in the wrong farm. Worker logins are tied to one farm.
4. **Two kinds of caller:** members (Google/Supabase JWT, fixed roles
   `owner`, `manager`, `office` (shown as "Admin": workers and hours only),
   `viewer`; old stored `admin` = Owner) and workers (PIN login, API-issued
   JWT, role `worker`). Five areas: `field`, `sales`, `team` (workers),
   `hours`, `setup` (people, roles, farm profile, fields, work types). Each role is a fixed
   list of abilities in `src/common/auth/permissions.ts` (the one place; the
   app mirrors it in `worker-app/src/lib/permissions.ts`, keep them in
   step). There is no per-person Custom access any more: saved lists are
   ignored. Restrict with `@Can('<area>:read|write')` (Write includes Read;
   `@MembersOnly()` keeps workers off edit/delete). A refusal says "Your
   role can't do this. Ask an Owner if you need it." and never names an
   area: people see these messages, so keep ability names out of them.
   Never check a role name in a service. Workers only ever see their own entries
   (tree checks too: `GET /v1/trees/:id/checks` and the records copy filter
   by `workerId`),
   with one exception: `GET /v1/harvests/farm` (Gagan, Dec 2026: Sonu
   saved a harvest Prabha had already saved) lists everyone's harvests of
   the last `days` (1–7, default 2) farm days to anyone with `field:read`,
   workers too: `toFarmHarvestView` (crop, kg, grade, who, photos, `mine`;
   never notes or client ids), at most `FARM_HARVEST_LIMIT` (200). It is
   read only: fixing or deleting another person's entry is still refused,
   and the worker app shows them without a pencil. Workers
   may fix or delete only their own work / harvest entries for 24 hours
   after saving: call `assertMayChange(ctx.principal, row)`
   (`src/common/auth/own-entry.ts`) in the service instead of `@MembersOnly()`.
5. **Ids are BigInt** in the database and strings in JSON (`main.ts` patches
   `BigInt.prototype.toJSON`). Accept ids as digit strings (`ID_PATTERN`,
   `IdString()`, `IdParamPipe` in `src/common/utils`).
6. **One error shape** (`src/common/http/api-error.ts`, sent by
   `AllExceptionsFilter` and the rate limiter):
   `{ statusCode, error: { code, message, details? }, requestId? }`.
   `message` is always one readable string (the app shows it), `details`
   lists validation problems, `requestId` is Vercel's `x-vercel-id`. `code`
   is stable for clients to branch on: the status's default (`NOT_FOUND`,
   `VALIDATION`, `RATE_LIMITED`, `INTERNAL`…) or a specific one thrown with
   `coded(XException, 'CODE', message)` (list in `ERROR_CODES`: `ROLE_CANT`,
   `MEMBERS_ONLY`, `NOT_YOURS`, `LOGIN_EXPIRED`, `PICK_FARM`, `NO_PIN`,
   `WRONG_PIN`, `PIN_LOCKED`, `EDIT_CONFLICT`, `APP_TOO_OLD`,
   `BAD_API_KEY`, `PREVIEW_ONLY`, `VIDEO_LIMIT`…). Never rename a code; add new ones.
7. **Validate every input** with class-validator DTOs. The global
   ValidationPipe uses `whitelist: true`, so undecorated fields are dropped.
8. **Swagger is generated** from DTOs by the `@nestjs/swagger` plugin
   (`nest-cli.json`). A JSDoc comment on a DTO field becomes its description.
   The plugin only reads files named `*.dto.ts`, so answer shapes live
   there too (`public-responses.dto.ts`, error envelope `ApiErrorDto` in
   `src/common/http/api-error.dto.ts`) and endpoints say what they answer
   with `@ApiOkResponse({ type })`. Both documents are built in
   `src/common/http/openapi.ts`.
9. **Migrations are additive.** Never edit a migration that's in
   `prisma/migrations/`; add a new one. Don't add columns to existing tables
   that old code reads unless the migration ships first.
   Give every new foreign key column an `@@index` (Supabase's performance
   advisor flags unindexed ones; `20261208090000_foreign_key_indexes` added
   the 17 it found, including `created_by` / `updated_by`, which deleting a
   profile scans).
10. **Offline-safe writes:** creates that phones send carry a `clientId`;
   retries must return the existing row, never duplicate (see
   `ActivitiesService.create`). Wrap that returned row in `replayed(view)`
   (`src/common/http/replay.ts`) so the answer carries
   `Idempotent-Replayed: true`, and for entries workers save call
   `assertOwnReplay(principal, row)` first (409 `CLIENT_ID_TAKEN` for
   someone else's row).
   **Edits and deletes phones keep a copy of** (work entries, harvests,
   sales, customers, plantings, trees, expenses) follow three more rules:
   - Every update sets `version: { increment: 1 }` (the AppSheet imports
     too) and views carry `version`. PATCH takes `If-Match: <version>`
     (`parseIfMatch`, `src/common/http/if-match.ts`); the repository puts
     it in the `where` (`versionedWhere`) and the service wraps the call in
     `updateOrConflict`, so a stale edit is 409 `EDIT_CONFLICT` and changes
     nothing. Without the header the edit applies (last write wins).
   - A delete runs in one `$transaction` with `noteDeletion(...)`
     (`src/common/utils/deletions.ts`): a `deletions` row (kind + id) that
     phones learn deletes from. Rows older than `DELETIONS_KEEP_DAYS` (90)
     are pruned there.
   - A model the records copy sends needs `updatedAt` and an
     `@@index([farmId, updatedAt])`: `GET /v1/records?since=` reads it.
11. **REST conventions:** DELETE answers 204 with no body (`@HttpCode(204)`,
   service returns nothing) unless the body says something the caller
   needs (crops: deleted or hidden). Lists that hide turned-off entries take
   `ShowHiddenDto` (`?all=true`, old `includeInactive` still read) and
   `showHidden(q)`. Fixes are PATCH with "send only what changes; null
   clears".

- **"View as" (Owner previews other roles, for testing; agreed with the
  owner Dec 2026).** It never changes anyone's role. Member roles (Manager,
  Admin, Viewer) are shown only on the Owner's phone (the API still sees
  the Owner; see `worker-app/AGENTS.md`). "View as Worker" needs the
  worker's own data, so `POST /v1/workers/:id/preview` (`setup:write` +
  `@MembersOnly`: Owners only; active worker of the caller's farm, else
  404) answers a normal worker session plus `preview: true`, signed with
  a `preview` claim and a 1-hour life (`PREVIEW_TTL_MINUTES`,
  `WorkerTokenService.sign(worker, { preview: true })`). Rules for such a
  login: `FarmAccessGuard` lets it `GET`/`HEAD` only and refuses anything
  else with 403 `PREVIEW_ONLY` (`PREVIEW_ONLY_MESSAGE`) before any rule
  runs, so it can't save, fix, delete, rename, renew or send app-use
  events; `link-google` refuses it too; minting it counts no login, no PIN
  try and writes nothing. Its `FarmContext` carries `preview: true`:
  anything that counts usage or logins must skip those requests (the app
  also records no app-use events while previewing).
  **"View as" one person** (optional, under View as → Manager; Gagan,
  Dec 2026: "see that manager's own tasks", default stays the generic
  Manager view): `POST /v1/people/:id/preview` (membership id;
  `setup:write` + `@MembersOnly`; 404 off the farm, 400 for yourself)
  answers `{ token, expiresAt, member: { id, name }, role, permissions,
  preview: true }`. The token is the API's own (issuer
  `WORKER_TOKEN_ISSUER`, audience `MEMBER_PREVIEW_AUDIENCE`, subject = the
  member's profile id, `farmId`, one hour:
  `WorkerTokenService.signMemberPreview` / `verifyMemberPreview`;
  `isWorkerToken` is false for it). Only `FarmAccessGuard` accepts it
  (`memberPreviewContext`): GET/HEAD only (else 403 `PREVIEW_ONLY`), only
  its own farm, the member's role read fresh each request
  (`resolveFarmForUser`: 403 `NOT_FARM_MEMBER` once removed), and
  `preview: true` on the context with principal = that member, so
  answers such as tasks' `mine` are theirs. Google-only endpoints
  (`JwtAuthGuard`: `/farms`, `/auth/*`, push devices) refuse it.
- **Temporary hires ("Other"):** a member's work entry may carry
  `otherWorker` (`activities.other_worker`, the name typed, up to 60
  characters) instead of `workerId`, for someone who isn't a registered
  worker (both at once is 400; workers can't send it). `enteredByLabel` and
  the labour report's `by:` grouping use it (`by:other:<lower-case name>`),
  so a temp hire's hours don't count as the owner's.

## Dates and time zones (Gagan, Dec 2026)

**Every day and time is the farm's (India, IST), on the server and in the
app, wherever the phone is.** Gagan: "Timezone has to be IST where the farm
is. Everywhere. Even if I make an entry." The owner often uses the app from
California and workers from India; the phone's own zone must never decide a
day or a time shown.
- **Entry days are the farm's day.** Work, harvest, sale, planting, tree
  check and task days are plain dates (`@db.Date`, no time), counted in the
  farm's time zone (`farms.timezone`, default `Asia/Kolkata`), never the
  phone's: an entry made at 7 PM in California is saved on the next India
  day, so records group on one calendar and match Today. Default dates on
  new entries, Today / Yesterday chips and "can't be after today" all use
  that day. The app works this out (`todayISO` → `farmDayOf`,
  `worker-app/src/lib/farmTime.ts`); `GET /v1/farms` and the worker device
  setup / login answers send each farm's `timezone` for it (missing = India).
- **Moments are stored in UTC** (`created_at`, `updated_at`, `done_at`,
  photos' `taken_at`) and **shown on the farm's clock**: "1 Dec, 9:14 PM"
  is India's time even on a phone in California, which also gets the zone
  named ("1 Dec, 9:14 PM IST", `formatDateTime` / `farmClock` /
  `farmZoneName`). Shown as a day, the farm's day of that moment
  (`formatMomentDay`, e.g. "Added by … · 10 Dec"). Never format a moment
  with `getHours()`, `getDate()`, `toLocale…String()` or `Intl` without the
  farm's zone.
- The API's own "today" (`farmDay` in `tasks.service.ts`, `istDay`, Today,
  overdue tasks, planting checks, usage days, Drive file names, photo feed,
  harvest-share weeks and farm-health weeks) is India's day (fixed +5:30;
  the public availability reads `farms.timezone`). SQL that turns a
  timestamp into a day converts it first:
  `(col AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date`, never a bare
  `col::date` (that is the UTC day: up to 5½ hours off). Vercel and the
  database both run in UTC, so `new Date().toISOString().slice(0, 10)` is
  the UTC day too: use `farmDay(now)`. A farm outside India would need these
  to read `farms.timezone`.
- Photo times from EXIF without a zone are the camera's local time
  (`photoMeta.ts` on phones; `+05:30` for AppSheet imports); they are still
  shown on the farm's clock.
- Entries saved before Dec 2026 from the US may sit a day early: phones
  never sent their zone, so they can't be told apart and were left as
  they are (fix one by changing its date).

## Announcing new features (Gagan, Dec 2026)

Only **key** features are announced, and only inside the app, the way the
best apps do it: a small tip next to the new control the first time the
person reaches that screen (`<FeatureTip id>`, items in
`worker-app/src/lib/whatsNew.ts`): one line, its title, with the rest a
tap away (keep titles short and complete). Never a pop-up on launch. At most one
tip per app session, dismissible, never shown again, only to the roles it
applies to (by permission), never during "View as". A truly big launch may
use `big: true` (a short bottom sheet on that screen). Routine changes,
fixes and polish get no announcement (`announce: false` or no item). When
you ship a key feature, add its item and tip in the same change; ids are
never reused or renamed.

## Security rules

- Never commit secrets. Real values live in `.env` (git-ignored) and Vercel.
- Don't weaken worker auth: PINs are scrypt-hashed (`src/common/auth/secrets.ts`),
  new PINs are 6 digits (sign-in still takes old 4–5 digit ones; the Workers
  screen flags them via `shortPin` / `workers.pin_digits`), 5 wrong PINs lock
  the worker, each lock in a row lasts longer (`lockMinutes`: 15 min, 30,
  1 h … 1 day; `workers.pin_lockouts`, reset by a good login or a new PIN),
  `tokenVersion` revokes old tokens. Join
  codes are looked up by hash; the readable code is also kept (owner's
  choice, so the Workers screen can show it) and only people with `team:write` or
  `field:write` can read it (not a Viewer).
- **Google sign-ins only.** `JwtAuthGuard` refuses Supabase tokens whose
  `app_metadata` doesn't show Google: invites and workers' Gmail trust the
  token's email, and only Google has verified it. Keep Supabase's Email
  provider off too.
- **Supabase tokens are ES256 (checked against the project's JWKS); HS256
  only with a real secret.** `JwtAuthGuard` refuses an HS256 token unless
  `SUPABASE_JWT_SECRET` is at least 32 characters (`MIN_HS256_SECRET`),
  and pins the algorithms on each path. The live API has no
  `SUPABASE_JWT_SECRET` (Supabase signs with ES256), and jose accepts an
  empty HMAC key, so a missing secret must never become an empty key
  that verifies tokens anyone can sign.
- The service-role key stays on the server; phones get signed upload URLs.
- **Farm photos are private** (bucket `farm-photos`, not public). The database
  keeps each photo's canonical address (`…/storage/v1/object/public/farm-photos/<farmId>/…`,
  what `POST /v1/uploads/photo` returns as `publicUrl`), but nobody can open it.
  `src/common/http/photo-links.ts`: an onSend hook (before the ETag) swaps
  those addresses in JSON/CSV answers (only the caller's own farm folder
  on farm endpoints, `req.farmContext`, and `<farm>/documents/…` only on
  `/v1/farm-documents`: `signScope`, so an address typed into a note never
  becomes a working link) for signed links
  `/v1/photos?p=<path>&e=<expiry>&s=<hmac>` (key derived from
  `WORKER_JWT_SECRET`; valid until the end of the week (Monday 00:00 UTC)
  + 7 days, the same all week so ETags and image caches hold);
  `PhotosController` checks the signature and redirects to a
  10-minute Supabase link. With `&w=` it answers with a small copy instead
  (`PhotoSizesService`, sharp, at most 3 shrinks at once per server copy;
  `SIZE_SPECS`): `400` tiles and `1024` (farm health) JPEG short side,
  `1280` the full-screen viewer, WebP long side (~3× smaller than the old
  `1600` JPEG, which older apps still ask for). Made from the original the
  first time and kept in the bucket under `sizes/<w>/<path>` (outside every
  farm folder, so no signed link can name it; the photo backup skips it);
  making a `400` tile from an original also makes the `1280` copy in the
  background, so it's ready before anyone taps, and `npm run photos:sizes`
  (Actions → "Tools (run by hand)" → photo-sizes, dry run by default) made both for
  photos stored before. Sent with `public, max-age=<until the link
  expires>, s-maxage=…, immutable`, so phones and Vercel's edge keep it (a
  repeat from the same region never reaches Mumbai; the signed address is
  the only key, so `public` exposes nothing more than the link does).
  A photo sharp can't read (HEIC) falls back to the redirect.
  Imported AppSheet originals are 3-7 MB, so tiles must never load the
  original. A preHandler hook turns signed links sent back in
  a body into the canonical address, so nothing expiring is ever stored.
  Never return or store raw storage addresses some other way. The
  "Supabase settings" workflow keeps the bucket private (only once the live
  API serves signed links).
- **Bucket limits and what sharp may read** (Dec 2026 security review):
  the "Supabase settings" workflow keeps `farm-photos` to photos, short
  videos (mp4, mov, webm, 3gp), voice notes (m4a, aac, webm audio, ogg) and PDFs (`BUCKET_TYPES`) of at most 15 MB
  (`BUCKET_MAX_BYTES`), so a signed
  upload can't fill the free plan or store a web page. Before shrinking,
  `photoFormat` checks the file's first bytes: only JPEG, PNG, WebP and
  HEIC/HEIF reach sharp (never SVG, GIF, TIFF, PDF), and
  `MAX_INPUT_PIXELS` (60 MP) stops decompression bombs. Keep sharp
  current: it decodes files strangers' phones send.
- **Videos** (Gagan, Dec 2026: every photo option also takes videos;
  `src/common/utils/videos.ts`). A video is a "photo" of its entry: the
  same `photos` input and photo tables, no new column. What marks it is
  where it is stored: `POST /v1/uploads/photo` with a video type
  (`VIDEO_TYPES`: mp4, quicktime, webm, 3gpp) signs
  `<farmId>/videos/<YYYY-MM>/<uuid>.<ext>` instead of `activities/`
  (`isVideoPath`, `NOT_VIDEO`). Rules that keep it cheap:
  - **Space:** each farm's videos may take `VIDEO_MONTHLY_MB` (default
    150, 0 = videos off) per calendar month, counted from Supabase's list
    of that month's folder before signing (`UploadsService.folderBytes`);
    past it 403 `VIDEO_LIMIT` (photos still go). Each file is at most 15 MB
    (bucket) and the app keeps only videos up to 30 s. Videos also go to
    the farm's Drive (the phone sends the file as its "original"), so the
    weekly photo backup skips `<farm>/videos/` (`--with-videos` to include).
  - **Never read as an image:** `/v1/photos` answers 404 for a video with
    `&w=` (shrinking would download the whole video for nothing) and
    redirects without it, which is how videos play. `photos:sizes` skips
    them; the farm health report and farm review never send one to Claude
    (`NOT_VIDEO` in `FarmHealthRepository.candidates`); the public API
    leaves them out of harvest and tree photos and the availability photo.
  - Playback egress counts against the free plan's 5.5 GB a month (a
    5 MB video played 100 times is 0.5 GB). If storage gets tight, lower
    `VIDEO_MONTHLY_MB` on the API; a later step could drop month-old videos
    from Supabase once they are in Drive.
- **Voice notes** (Gagan, Dec 2026: workers who can't type speak a note of
  up to 30 s on Add work, Add harvest and Photo update; app side in
  `worker-app/AGENTS.md`). A voice note is one more "photo" of its entry,
  exactly like a video: `POST /v1/uploads/photo` takes `VOICE_TYPES`
  (`audio/mp4`, `audio/x-m4a` → `.m4a`; `audio/aac`; `audio/webm` →
  `.weba`, so it is never taken for a WebM video; `audio/ogg`) and signs
  them into the same `<farmId>/videos/<YYYY-MM>/` folder, so they share
  `VIDEO_MONTHLY_MB` (`RECORDING_TYPES`, `isRecordingType`) and everything
  that skips videos skips them (`isVideoPath` knows the audio extensions:
  no `&w=` copies, no sharp, no Claude, not on the public API, not in the
  weekly backup). The photo feed leaves them out (`NOT_VOICE` in
  `SHOWABLE`, by extension): they show on their own entry (the Work log,
  harvests, the worker's day), never in the photo grid. 30 s of mono AAC
  at 32 kbps is about 120 KB. They go to Drive like videos (the phone sends
  the file as its own original). The "Supabase settings" workflow's
  `BUCKET_TYPES` lists the audio types. No new endpoint or column.
- **Photos must be ours:** every create that takes `photos` passes them
  through `ownFarmPhotos(ctx.farmId, dto.photos)` (`src/common/utils/photos.ts`):
  only files in our storage under that farm's folder are accepted (400
  otherwise), so nobody can attach a link to another site.
- **Supabase's automatic web API is closed**: migration `close_data_api`
  revokes the `anon` / `authenticated` roles from every table, so the
  publishable key in the web app can't read or change data. All data goes
  through this API. As a second lock, migration `enable_rls` turns on row
  level security on every table with **no policies** (deny by default for
  those roles; the API and imports connect as the table owner, which it
  doesn't apply to). **A migration that creates a table must also run
  `ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;`**: CI fails otherwise.
  The "Supabase settings" workflow re-checks all this after every
  migration, prints Supabase's security advisor counts, and keeps Email
  and anonymous sign-in off.
- PIN tries are counted *before* the PIN is checked (`reservePinTry`), so
  parallel guesses can't slip past the lock. Removing a member also deletes
  their invite, or their next sign-in would re-add them.
- This repo and its Actions logs and artifacts are public: workflows print
  counts and yes/no only, and the database backup is uploaded only
  encrypted (`BACKUP_PASSPHRASE`).
- The phone outbox marks each entry with the worker who saved it (`by`);
  on a shared phone it is sent only with that worker's login.
- CSV output goes through `csvCell` (defuses spreadsheet formulas).
- **Rate limit** (`src/common/http/rate-limit.ts`): signed-in calls count
  per login (the bearer token's `sub`, read without verifying: the guards
  verify it), 300 a minute each, plus 1,500 a minute per address for all
  logins together (a farm's workers often share one Wi-Fi or a carrier's
  shared address, so per-address alone throttled the whole farm). Calls
  without a token: 300 a minute per address (IP from Vercel's
  `x-real-ip`). Sign-in endpoints: 30 a minute per address
  (`worker-auth/device|login|code|code-login|google|link-google`, `auth/login-event`).
  Public API calls with a partner key: 3,000 a minute per key and per
  address (`partnerLimit`).
  Each serverless copy counts on its own, so it slows a flood rather than
  capping it exactly. Limits match the route Fastify matched
  (`routePath`: `req.routeOptions.url`), never the raw URL: an encoded
  spelling such as `/v1/worker-auth/%6Cogin` reaches the same handler and
  used to get the 300-a-minute limit instead of the sign-in one.
- **CORS** (`src/common/http/cors.ts`, `corsOptionsFor`, set per request in
  `main.ts` through @fastify/cors's `delegator`): `/v1/public/...` allows
  every origin (GET/HEAD, no credentials). Everything else: `CORS_ORIGIN` if
  set; otherwise production allows only `https://kovana-farm-app*.vercel.app`,
  local dev allows any page. Phone apps send no Origin and are never affected.
  A new request header the web app sends must be added to `allowedHeaders`
  there, or browsers refuse the call at the preflight (`If-Match` is listed).
  The same goes for methods: `methods: APP_METHODS` must list every method
  an endpoint uses. @fastify/cors defaults to GET, HEAD, POST, and Nest's
  defaults don't reach a `delegator`, so from Dec 2 to Dec 6 2026 browsers
  refused every PATCH, PUT and DELETE from the web app and it said "No
  internet connection" (Gagan changing a worker's role). Phones send no
  preflight and never noticed. `test/unit/common/cors.spec.ts` sends real
  preflights through @fastify/cors with `corsDelegator` (what `main.ts`
  uses) for every method found on a controller, so a new method or a
  dropped one fails CI.
- **App version** (`src/common/http/app-version.ts`): the app sends
  `X-App-Version` (its `app.json` version, also inside OTA updates) and
  `X-App-Platform`. `MIN_APP_VERSION` on the API (unset = off) makes calls
  from older apps 426 `APP_TOO_OLD` with an "update the app" message; no
  header is never refused. Before a change older apps can't handle: bump
  `version` in `worker-app/app.json`, ship it, then raise
  `MIN_APP_VERSION`. The app treats 426 as "try later", so queued entries
  wait for the update instead of being refused.
- **/docs is hidden in production** (`VERCEL_ENV`/`NODE_ENV` = production)
  unless `API_DOCS=on`; it is served locally. The smoke test expects 404.
  The public API's own docs (`/v1/public/docs`) are always served.
- **Dependabot** (`.github/dependabot.yml`) opens weekly PRs: minor + patch
  grouped per package, majors skipped (plan those), security fixes any time.
- **Public API** (`src/modules/public`, `/v1/public/farms/:slug[/harvest-summary|/harvests|/crops|/availability|/trees]`):
  read-only, no sign-in, for websites and partners (kotaearth.com). It is
  kept apart from the app's endpoints on purpose: never expose an app
  endpoint to outsiders, add a public one here instead. Rules:
  - Only farms in `PUBLIC_FARMS` (default `kovana`; the old name
    `PUBLIC_HARVEST_FARMS` is still read) answer; any other slug is 404
    without a database lookup, the same as a missing or inactive farm.
  - Display fields only, chosen with explicit Prisma `select`s
    (`PUBLIC_HARVEST_SELECT`): never notes (they can hold private remarks),
    workers or who entered/edited a record, customers, prices, sales,
    join codes or settings. A test checks the harvest select.
  - Lists answer `{ data, nextCursor }` (cursor = last harvest id, newest
    first); summaries reuse the baseline rule (all time includes
    `crops.baseline_kg`).
  - Every answer carries `Cache-Control: public, max-age=300, s-maxage=300,
    stale-while-revalidate=600` (`PUBLIC_CACHE`), so Vercel's edge serves
    repeats. Photo links in answers are signed and expire (about a week).
  - Its own OpenAPI docs are always served at `/v1/public/docs`
    (`-json` for the spec); they list only `PublicModule`, with every
    answer's shape (`dto/public-responses.dto.ts`) and the error envelope.
    Changing a public answer's shape breaks outside sites: add fields,
    don't rename or remove them; a breaking change needs a new path. CI
    enforces it: `scripts/ci/public-spec.mjs` builds the document from
    `dist/` (Nest `preview` mode, no database) and compares it with the
    committed `docs/public-openapi.json`. Anything removed or retyped fails
    as BREAKING; anything new fails until you run `npm run spec:public`
    and commit the file in the same change.
  - The harvest list's `nextCursor` is an opaque `(harvestDate, id)`
    keyset (`encodeCursor`), so a harvest deleted between pages can't end a
    partner's walk early. A bare harvest id (the old cursor) still works.
    Summaries are one `GROUP BY` query (`harvestGroups`).
  - **Availability** (`/availability`, `availability.ts`, agreed with the
    owner Dec 2026; kotaearth.com's produce page and homepage badges): per
    active crop that isn't `TREE`, only a status, never kilograms or
    sales. Each crop counts harvests in its shelf life (the last
    `shelfLifeDays` farm days, today included) and sales in shelf life +
    `SALE_GRACE_DAYS` (3): sellable = harvested × (1 − `HOME_RESERVE` 0.2),
    left = sellable − sold; `AVAILABLE` from `LOW_STOCK_KG` (1 kg), `LOW`
    above 0, else `UNAVAILABLE`. Shelf life: `crops.shelf_life_days`, else a
    common-sense one by name (`SHELF_BY_NAME`: greens 3, stored roots /
    garlic 30, dried seeds / dal 180…), else by category. The owner's
    `crops.stock_override` (`AVAILABLE` | `OUT_OF_STOCK`, app: Crops →
    "Stock on the website") wins. Sums are one `$queryRaw` with correlated
    subqueries over the crops' windows (`stockWindows`); the photo is the
    newest non-Drive harvest photo inside the window. `crops.description`
    is the one public line per crop (unlike `notes`). The AppSheet harvest
    import fills `description` / `shelf_life_days` from the Crops tab
    (`fillCropDetails`, `Description` and any `Shelf Life…` column) only
    where ours are empty, so a value set in the app is never replaced.
  - **Trees** (`/trees`, `PUBLIC_TREE_SELECT`; kotaearth.com's trees page):
    tag, species, field name, health, tagged day, checks newest first with
    their photos (non-Drive, with `caption` "Full" / "Trunk" / "Leaves" / "Extra" and `takenAt`).
    Never tree or check notes, or who checked.
  - **Partner keys** (optional `X-Api-Key`, table `partner_keys`, only the
    sha256 stored, `npm run partner:key`): `PartnerKeyGuard` checks the key
    belongs to the farm in the URL and isn't revoked (else 401
    `BAD_API_KEY`), remembers lookups 5 minutes per server copy and writes
    `last_used_at` at most hourly. A key only buys its own rate limit; it
    never unlocks more data, so never put anything behind one.
- **Account deletion** (stores require it): `DELETE /v1/auth/me` deletes the
  person's invite, unlinks workers' Google, deletes the profile (memberships
  cascade; `created_by` on records becomes null) and their Supabase sign-in
  (admin API, service-role key). A farm's only Owner gets 409 and must hand
  over first. The app's More tab has "Delete my account".
- **Privacy policy** is `worker-app/public/privacy.html`
  (https://kovana-farm-app.vercel.app/privacy.html). When the app starts
  keeping new kinds of data, update it and `docs/STORE.md` (store privacy
  answers, listing, review notes, reviewer demo farm) in the same change.

## Monitoring and backups

- **Errors:** server errors (5xx) go to Sentry when `SENTRY_DSN` is set on
  the API (`src/common/monitoring/errors.ts`, called from
  `AllExceptionsFilter`). Request bodies, headers, cookies and query strings
  are stripped (`scrub`): bodies hold PINs and Google tokens. The app
  reports crashes the same way with `EXPO_PUBLIC_SENTRY_DSN`
  (`worker-app/AGENTS.md`), but never a phone's lost connection (any
  browser's "Failed to fetch" / "Load failed" / NetworkError / abort: dropped
  in `beforeSend`); it reports an unanswered call only when the API's
  `/v1/health` still answers (the server is up but refused the app). A real
  outage shows as the API's own 5xx reports and the Uptime workflow. Unset = off. Vercel previews (`VERCEL_ENV=preview`)
  never report: API previews have no database and crash at startup by
  design, which used to fill the live Sentry with noise. Live: Sentry projects
  `kovana-api` and `kovana-app`; their DSNs (public values) are in
  `deploy.yml`, which sets `SENTRY_DSN` / `EXPO_PUBLIC_SENTRY_DSN` on the
  Vercel projects at each production deploy (`scripts/ci/vercel-env.mjs`;
  repo variables `SENTRY_DSN_API` / `SENTRY_DSN_APP` win), and the app DSN
  is in `worker-app/eas.json` and `expo.yml` for phone builds and updates.
  Actions → "Tools (run by hand)" → sentry-check (`tools.yml`) sends a test message to both.
- **Alerts: one issue, not an email per failed run** (Gagan, Dec 2026:
  "so many jobs… when they fail I keep receiving emails"). Scheduled jobs
  report problems that need a person to one GitHub issue, **"Kovana app
  needs attention"**, through `scripts/ci/alert.mjs` (`open <key> <file>` /
  `clear <key>`; the workflow needs `issues: write`). Each problem is one
  keyed section; the owner (`ALERT_MENTION`, default `gaganmani90`) is
  @-mentioned, so emailed, only when the issue opens or a new key appears,
  and the same problem seen again only edits its section. The issue closes
  when its last item is cleared. Keys: `uptime`, `backup`, `drive-copy`,
  `drive-backup` (the monthly database copy in Drive; that step is
  `continue-on-error`, the dump is safe as an artifact) (all from Backup's
  `report` job), `renewals`, `supabase-token` (Supabase settings). Two
  jobs opening it at once can make a second issue; the next call folds it
  into the oldest.
  Rules for workflows: retry what can flake (curl `--retry`, `docker pull`
  in a loop) before calling anything a failure; a real outage or lost
  backup still fails the run *and* adds its item; something that heals
  itself or only needs the owner some day (a few photos not in Drive, a
  token Renewals also checks) is a `::warning::` plus an item, never a red
  run after every deploy. Clear the key on the next good run. Messages are
  public: say what is wrong and what to do, never values. GitHub's own
  failure emails can then be turned off by the owner (Settings →
  Notifications → Actions); PR checks stay visible on the PR. Jobs that
  only run by hand live in one workflow, "Tools (run by hand)"
  (`tools.yml`: photo-dates, photo-sizes, shrink-appsheet-photos,
  file-documents, performance, sentry-check): add a new one-off there as a
  choice instead of a new workflow file.
- **Renewals** (Gagan, Dec 2026: "the app should not require any
  maintenance for the next year"; `docs/RENEWALS.md` is the full list of
  what expires and what only the owner can do): `.github/workflows/renewals.yml`
  runs every Monday. It re-enables every scheduled workflow through the API
  (GitHub switches them off in a public repo after 60 days without a
  commit), then `scripts/ci/renewals.mjs` checks the Supabase, Vercel,
  Expo and Google keys in GitHub secrets, that the Supabase project isn't
  paused, the Apple certificate and App Store profile on Expo, the HTTPS
  certificates, the `kotaearth.com` registration and the dates in
  `.github/renewals.json`. Anything broken or near its end becomes the
  item "renewals" on the alerts issue (below), removed by the first clean
  run; the run stays green. When you add a secret, token or anything else
  that can expire, add a check there (or a date in `renewals.json`) and a
  line in `docs/RENEWALS.md` in the same change. New tokens are made
  without expiry where the service allows it (Supabase, Vercel, Expo).
- **Uptime:** `.github/workflows/uptime.yml` checks `/v1/health/ready` and
  the web app every 15 minutes (each retried for about a minute); an
  outage fails the run and adds "uptime" to the alerts issue, and the first
  good check removes it.
- **Backups:** `.github/workflows/backup.yml` dumps the live database every
  night (03:00 India time) and copies every photo on Sundays
  (`scripts/ci/backup-photos.mjs`), encrypted with `BACKUP_PASSPHRASE`, kept
  30 days as workflow artifacts. Restore steps are at the top of the
  workflow. **Once a month the database dump is also kept for good in the
  farm's Google Drive** (Gagan, Dec 2026: "its important data"): after the
  nightly dump, `npm run backup:to-drive` (`scripts/db-to-drive.ts`, helpers
  in `scripts/backup/drive-backup.ts`) asks the Drive copy script for the
  `Database_Backups` folder (next to the AppSheet photo folders) and, when
  this month has no copy yet, uploads the same encrypted file as
  `Kovana db <day>.dump.gpg`, so a missed night is made up the next. It
  goes through `Code.gs` with `DRIVE_COPY_SECRET` only (never a phone
  ticket; `BACKUP_FOLDER` / `BACKUP_NAME` there; a test checks the names
  match), files are only added, and nothing is ever deleted from Drive.
  A refused copy (e.g. `Code.gs` not redeployed: "unknown folder") keeps
  the backup green and adds `drive-backup` to the alerts issue.
  Restore one like an artifact (`gpg --decrypt`, `pg_restore`): it's a
  standard Postgres dump, so it restores into any Postgres. Deploys still back up first too. The photo copy skips the
  AppSheet imports (`…/appsheet/…`, copies of the farm's AppSheet Google
  Drive folder) unless a manual run ticks `with_appsheet`, and videos
  (`<farm>/videos/…`, in Drive too) unless run with `--with-videos`.
- **Supabase free plan** (org "Kota Farm"): 1 GB storage, 5.5 GB egress a
  month; over it, Fair Use restrictions apply. Every byte the API, a script
  or a workflow downloads from the bucket counts as egress (Vercel is
  outside Supabase). One pass over every original (`photos:sizes` on all
  photos, a full photo backup) is ~1.7 GB, so: never loop over originals
  for something a `sizes/` copy can do, run backfills once (and with
  `--days` when possible), and check Supabase → Usage after any job that
  reads every photo. Videos are capped per farm and month
  (`VIDEO_MONTHLY_MB`, see Security rules → Videos). Dec 2026: ~2 GB stored (AppSheet originals 1.7 GB,
  `sizes/` 0.29 GB, app photos 3.5 MB); the egress spike was two backfill
  passes on Dec 5.
- **AppSheet originals are shrunk in our bucket** (Gagan, Dec 2026, to stay
  on the free plan): `npm run photos:shrink-appsheet` (Actions → "Tools
  (run by hand)" → shrink-appsheet-photos, dry run by default;
  `scripts/shrink-appsheet-photos.ts`, plan in `scripts/import/shrink.ts`)
  writes a 1600 px JPEG (like app photos) over each `…/appsheet/…` original
  bigger than 700 KB, **only when the AppSheet Drive folder has a file with
  the same MD5** (Supabase's eTag vs Drive's `md5Checksum`), made from the
  Drive copy so it costs no Supabase egress. Paths, database links and
  `sizes/` copies stay. The full-size originals live only in Google Drive
  from then on; photo dates were already read from their EXIF
  (`photos:dates`). The daily import uploads only photos it hasn't saved,
  so it never puts an original back.
  First run Dec 5 2026: 424 replaced (1,681 MB → 136 MB), 69 already
  small, 5 with no identical file in Drive left as they were; the bucket
  went from 1.99 GB to 0.44 GB.
- **Every farm photo goes to Google Drive** (Gagan, Dec 2026: all photos in
  the farm's Drive like the AppSheet ones, full size, from whichever phone
  took them), into the AppSheet folder's `Daily Work_Images` (work entries,
  photo updates), `Harvest_Images`, `Progress_Images` (tree checks) or
  `Plantings_Images`, named `Kovana app <India date> <id>.<ext>`
  (`src/common/utils/drive-copy.ts`). It goes through a small Apps Script
  web app running as the farm's Google account (`scripts/drive-copy/Code.gs`,
  with its setup steps) because a service account has no Drive storage and
  can't own files in a Gmail Drive; the import's service account stays
  read-only. Its `NAME` pattern must accept every extension the app stores
  (photos, and the video and voice extensions of `isVideoPath`): until
  Dec 17 2026 it took images only, so every video was refused ("bad name")
  and the nightly `photos-to-drive` job reported them ("drive-copy" on the
  alerts issue; before Dec 17 it failed the run every night). A change to `Code.gs` only
  counts once the owner pastes it into the Apps Script project and deploys
  a new version (Deploy → Manage deployments → edit → New version). Settings: `DRIVE_COPY_URL` + `DRIVE_COPY_SECRET`, GitHub
  secrets that `deploy.yml` also puts on the API in Vercel; unset = off.
  `/v1/health/ready` says `driveCopy: on|off` (never the values), and when
  those secrets exist the deploy's smoke test (`EXPECT_DRIVE_COPY`) fails
  a version without them, so Drive copy can't silently switch off.
  - **Only Kovana's photos** (Dec 2026 security review): the folder is
    one farm's own Drive, so tickets and the nightly copy are limited to
    `DRIVE_COPY_FARMS` (slugs, default `kovana`, `driveCopyFarms()`). Any
    other farm (the reviewers' demo farm, a new farm) gets 404
    (`NOT_THIS_FARM_MESSAGE`), so its phones drop the original instead
    of retrying. A ticket names a file, not its bytes, so never hand one
    to a farm whose Drive it isn't.
  - **Phones send the full-size original** (`worker-app/AGENTS.md` →
    Photos): after the entry is saved, `POST /v1/uploads/drive-original`
    (`field:write`; `DriveCopyService`) checks the photo is on one of the
    farm's entries and answers a ticket for that one file: folder, name,
    expiry (`DRIVE_TICKET_SECONDS`, 30 min) and an HMAC of them with the
    secret, which the script checks. The secret never reaches a phone, and a
    ticket can only add that file. 503 `DRIVE_OFF` when not set up, 404 for
    a photo not on the farm's entries.
  - **Fallback, nightly:** the "Backup" job `photos-to-drive` runs
    `npm run photos:to-drive -- --days 7` (`scripts/copy-photos-to-drive.ts`),
    which copies the app-size photo from our storage for any photo with no
    file of the same name (any extension) in Drive yet: older apps, or an
    original the phone gave up on. Without the secrets it says so and skips.
    Each copy is one storage read (~0.6 MB egress).

## Adding an endpoint (checklist)

1. DTO in `src/modules/<feature>/dto/` with class-validator decorators and
   a JSDoc comment per non-obvious field.
2. Repository method (Prisma only) → service method (rules, errors as Nest
   exceptions) → controller with `@UseGuards(FarmAccessGuard)` and `@Can('<area>:read|write')`.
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
- **App screens smoke test** (`worker-app/test/app/screens-smoke.test.tsx`):
  every screen under every role and every "View as", with the real
  sign-in providers, must settle with no errors (see `worker-app/AGENTS.md`
  → Tests). The browser end-to-end below can't cover owners or "View as"
  (they need a Google sign-in), so this test is what does.
- **End-to-end** (`.github/workflows/e2e.yml`, every pull request but
  docs-only ones): on an empty local Postgres it runs the migrations and
  seed, adds worker `E2E` (`npm run worker:add`, which prints the farm
  code), starts the built API, exports the web app pointed at it, serves it
  like Vercel (`scripts/e2e/serve.mjs`) and drives it with Puppeteer
  (`scripts/e2e/worker-flow.mjs`): Sign in with PIN → Kovana's names with no
  farm code → hold "Tap your name" → farm code → tap name → PIN pad → Add
  work → Weeding → Save, and checks `POST /v1/activities` succeeded. Then, from the page, it sends PATCH, PUT and DELETE to the API and
  fails if the browser refuses any (CORS; the API runs with
  `CORS_ORIGIN` = the served app, like production). A
  failure uploads `e2e-failure.png`. Nothing live is touched. It finds
  things by their visible text and the PIN pad's `aria-label`s, so when you
  rename a label it uses ("Add work", "Weeding", "Save", "Connect", "Your
  PIN", "Sign in with PIN", "Tap your name" (held: `testID` `farm-code-hold`), and "Skip" on the first-time intro shown after the first login), update the script in the same change. Run it locally with the
  commands in the workflow (needs Postgres and Chrome: `CHROME_PATH`).
  `deploy.yml` doesn't call it, on purpose (scheduled-workflow rule below).

## Deploy

`DEPLOY.md`. Two Vercel projects from this repo: the API (root, runs
`dist/main.js` per `vercel.json`) and the worker app (`worker-app/`), plus a
staging copy of each on a staging Supabase project.

- Pull requests: `.github/workflows/ci.yml` (API + migration checks) and
  `worker-app.yml`, plus `preview.yml` (Vercel previews, their Preview env
  vars, no migrations; skipped for forks and Dependabot). API previews have
  no `DATABASE_URL`, so they crash at startup: the production deploy's
  smoke test (before promote) is what catches a broken API. **Previews are
  opt-in: only PRs labelled `preview`** (previews on every push used half
  the daily limit and blocked production deploys). Previews only the
  part a PR changes (`worker-app/` → app, anything else → API): Vercel's
  Hobby plan allows **100 deployments a day** across both projects. An
  upload refused for that limit is a warning, not a failure (nothing goes
  live); any other refused upload fails the step.
- Push to `main`: `deploy.yml` runs both CI workflows, then `deploy-env.yml`
  for staging (only when the variable `STAGING_API_URL` is set), then
  production (backup → `prisma migrate deploy` → upload →
  `scripts/ci/smoke.mjs` → promote → smoke → auto-rollback). Checks that
  run right after promote ask again for up to ~30 s before failing (the
  live address can answer from the old version for a moment: on Dec 10
  2026 a good app build was rolled back that way, so swipe-to-delete never
  reached phones). Deploy jobs run
  only when the repo variable `DEPLOY_PIPELINE` is `on`. Each project is
  uploaded only if `scripts/ci/needs-deploy.mjs` finds changes in its part
  (`worker-app/` → app; anything else but `*.md` → API) or its settings
  (Sentry DSN) since the commit its live address serves (`--meta gitSha` /
  `settings` on every upload); when unsure it deploys, and Actions → Deploy
  → Run workflow always deploys both. When Vercel's daily limit refuses an
  upload, the step warns instead of failing (nothing goes live) and the
  daily 02:30 UTC Deploy run catches up. `migrate.yml`
  shares the `deploy` concurrency group and skips pushes while the pipeline
  is on, so migrations always run before the new API goes live.
- `scripts/ci/vercel-project.mjs` finds each project's account id, project
  id and deployment-protection bypass from `VERCEL_TOKEN` (projects
  `kovana-farm-api` / `kovana-farm-app`, by their `prj_…` ids, in team
  `team_l8ujzXCErlrQqWTY4DZdr5wB` by default, since a team-scoped token
  can't list its teams; repo variables override), so `VERCEL_TOKEN` is the
  only Vercel value GitHub needs.
- Phone apps (iOS / Android): GitHub Actions "Phone apps" (`expo.yml`,
  secret `EXPO_TOKEN`, Expo account `gaganmani90`) sends every `worker-app/`
  change on main to installed apps as an over-the-air update. It starts
  store builds (TestFlight; the Android install file and Google Play
  internal testing only while the repo variable `ANDROID_BUILDS` is `on`)
  only when no Expo
  build has the commit's native part yet, and never past the month's build
  limit (`scripts/ci/phone-builds.mjs`; `worker-app/AGENTS.md` → Build
  limit). **Never start a build any other way.** With the pipeline on,
  `deploy.yml` calls it after production, and it sends nothing (warning)
  unless the live API already serves that commit's API code: **phones must
  never get ahead of the API**. Don't add another trigger that publishes
  updates around this gate. See
  `worker-app/AGENTS.md` → Phone apps. Nothing in the pipeline needs a Mac.
  The App Store text (listing, manual release, review notes) is
  `worker-app/store.config.json`, pushed by "App Store listing"
  (`app-store-listing.yml`, EAS Metadata); it never submits for review.
- The web app's `EXPO_PUBLIC_*` settings are "sensitive" on Vercel, and
  `vercel pull` writes sensitive values empty, so the CLI build would point
  the app at localhost. `deploy-env.yml` passes the public values (API
  address, Supabase URL and publishable key, from `deploy.yml`, same as
  `worker-app/eas.json`) into the pulled env file with
  `scripts/ci/public-env.mjs` before `vercel build`; the smoke test
  ("app has the right API address built in") refuses a build without them.
  `preview.yml` does the same for previews (production API and Supabase).
- `scripts/ci/check-migrations.mjs` fails CI on non-additive SQL or edits to
  old migrations. CI's Postgres (`ci.yml`, `e2e.yml`,
  through `scripts/ci/start-postgres.sh`) and the `pg_dump` of the database
  backups (`backup.yml`, `deploy-env.yml`) get the official image from
  `scripts/ci/pull-postgres.sh`, which tries Amazon's, Google's and Docker
  Hub's registries in turn, three rounds: each refuses GitHub's shared
  runners at times (Docker Hub 429 on Dec 16 2026, Amazon "Data limit
  exceeded" on Dec 28, which stopped a deploy). Don't go back to a workflow
  `services:` container: it can name only one registry. Keep `/v1/health/ready` and the smoke checks passing.
- **No ES-module-only packages at runtime.** Vercel's function loader can't
  `require()` an ES module (local Node 22+ can, so it works on your machine
  and crashes every request on Vercel). `overrides` in `package.json` pin
  CommonJS versions for Nest 11's ones (`path-to-regexp` under
  `@fastify/middie`, `content-disposition` under `@fastify/static`), and CI
  loads the built app with `node --no-experimental-require-module`. If that
  step fails after an update, pin the offending package the same way.

## Planned (agreed with the owner)

- **The Google Sheet stays the source of truth.** The owner keeps entering
  data in AppSheet (sheet "Kota Farm Activities (2026)"); this system copies it
  in every day and must never write to the sheet. Don't plan to retire
  AppSheet or tell people to stop using it. Data covered (app
  `KotaFarmActivities2025`): Daily Work, Harvest, Sales, Plantings, Tree
  Progress, Crops… Import scripts read the owner's local copy of the
  workbook (never commit it; this repo is public) with the helpers in
  `scripts/import/` (`appsheet.ts` parsing, `files.ts` photo upload). Done:
  Harvest (`npm run import:harvests`, `clientId = appsheet:harvest:<ID>`) and
  Daily Work (`npm run import:daily-work`, `clientId = appsheet:daily:<ID>`;
  one line per category × zone at 0 people × 0 hours, since AppSheet kept no
  labour) and Sales + Customers (`npm run import:sales`; customers sharing
  a phone number are merged) and Plantings, Trees + Progress
  (`npm run import:plantings`). Plantings and tree checks keep photos in the
  shared `photos` table (one parent per row); harvest and work-log photos
  still use their own tables. The imports can run in the cloud:
  GitHub Actions → "AppSheet import" (`.github/workflows/appsheet-import.yml`)
  downloads the sheet and photos from Google Drive with a service account
  (`npm run import:fetch`, `scripts/import/drive.ts`) and runs them, daily
  at 16:07 UTC as a sync: new rows are
  added, rows changed in AppSheet are updated (`scripts/import/sync.ts`),
  rows edited in the new app (`updatedBy` set) are left alone, and photos
  missing one day are added on a later run. This
  repo is public, so import scripts print counts only, never names, phones
  or notes. The sync only reads the sheet (Viewer access); never give the
  service account edit rights or add code that writes back.
- **Scheduled jobs** (AppSheet sync, Uptime, Backup, daily Deploy catch-up,
  Reviewer demo farm) had never run on their own by Dec 2 2026. Most likely
  cause: GitHub ties a `schedule:` to whoever last changed that workflow
  file, and every one had last been pushed by the Claude app. A commit the
  owner merges on github.com should re-arm them. The weekly "Renewals"
  workflow also re-enables them so 60 quiet days can't switch them off.
  After an agent
  changes a scheduled workflow, check its `event=schedule` runs the next
  day; if none appear, the owner must merge a change to that file again.
- **Demo data:** `npm run demo -- add|remove` adds or removes ~30 days of
  made-up entries (clientId `demo:…`, workers named "… (demo)", PIN 123456)
  so screens have something to show; real rows are never touched.
  The separate "Demo Farm" (slug `demo`) for store reviewers is kept by
  GitHub Actions "Reviewer demo farm" (`reviewer-farm.yml`: makes the farm
  with `scripts/reviewer-farm.ts`, copying Kovana's crops, work types and
  fields via `scripts/demo/farm.ts`, sets its farm code from a committed
  sha256 hash, then `npm run demo -- add --farm demo`; weekly). Never commit
  the readable code (the repo is public).

## Known gaps (good next tasks)

- Owner screens in the app: a new phone opens on a Worker / Owner choice
  (`start.tsx`); owners sign in on `owner-login.tsx` (also linked from the
  worker setup and name screens) and land on the Today tab (`owner.tsx`)
  of a five-tab owner app (Today · Harvest · Money (Sales | Expenses) · Field · More, see
  `worker-app/AGENTS.md`), each part shown only to people with that
  permission. An Admin (office) gets Workers · Hours · More instead. Layout rule (agreed with the owner): data that changes daily
  or every season (work, harvests, sales, photo updates, tree checks,
  plantings) is up front and one tap to add; rarely changed setup data
  (crops, buyers, workers, people) sits under More → Lists / Farm setup.
  Everything you add is in one "+ Add" sheet, the same on every tab, in
  groups (Every day · Money · Plants & trees); More is only for looking
  things up (Gagan, Dec 2026: "easy to find").
  Plantings moved from Farm setup to Field (Gagan, Dec 2026: "it's on a
  field that keeps changing with the season"). CSV download screens are still to come.
- Audit: sales, customers, plantings, trees, tree checks and harvests keep
  `created_by` / `updated_by` (profiles) and `updated_at`; views carry
  `enteredByLabel` / `editedByLabel`. Set `updatedBy: editor(principal)`
  (`src/common/utils/audit.ts`) on every update.
- **Farm health report** (`src/modules/farm-health`, agreed with the owner
  Dec 2026): Claude looks at the photos workers already upload and writes a
  short weekly report per field / place / crop ("improving", "steady",
  "attention", "new"), with things to check and harvest photos whose scale
  reading differs from the weight typed in. **No new input on any form**
  (the owner refused a field picker on harvests): harvest photos are grouped
  by crop, work photos by the line's field, a photo update by its caption,
  else "Whole farm". Read with `GET /v1/farm-health[?week=YYYY-MM-DD]`
  (`field:read`, `@MembersOnly`; answers `on`: whether this farm is in
  `FARM_HEALTH_FARMS` with a key set, so the app says "off" instead of
  promising a Monday report); app: More → Reports → Farm health
  (`worker-app/src/app/farm-health.tsx`).
  - **Off unless** `FARM_HEALTH_FARMS` (slugs, e.g. `kovana`) and
    `ANTHROPIC_API_KEY` are set on the API; Vercel Cron calls
    `GET /v1/cron/farm-health` at 06:00 and 09:00 India time (`vercel.json`
    `crons`) with `Authorization: Bearer $CRON_SECRET` (404 without
    `CRON_SECRET`, 401 on a wrong one). Each run: (1) saves answers of
    finished batches, (2) on Monday writes last week's report (waits while
    answers are still coming; from Tuesday writes with what there is),
    (3) sends new photos in one Message Batch (half price).
  - **Token limits (the owner asked: don't waste tokens):** one photo per
    entry; at most `FARM_HEALTH_PER_GROUP` (3) per group a week and
    `FARM_HEALTH_PER_WEEK` (30) per farm; Claude gets a 1024 px copy
    (`&w=1024` signed link, fetched by Anthropic, never base64 from us);
    short prompts, `max_tokens` 400 per photo / 2500 per report, effort
    low, JSON schema output; a week with no useful photos saves a $0 report
    with no call; `FARM_HEALTH_MONTHLY_USD` (default 2) is a hard cap for
    all farms: the estimated cost is reserved before sending, the real cost
    (from `usage`) replaces it when answers arrive (`photo_notes.cost_usd`,
    `farm_health_reports.cost_usd`). Kovana: about $0.30 a month.
    Model `FARM_HEALTH_MODEL` (default `claude-sonnet-5-5`); prices in
    `PRICES` (`farm-health.logic.ts`): update them when adding a model.
  - Tables `photo_notes` (one row per photo looked at: kind + photo id
    unique, so a photo is never paid for twice; status
    pending / done / failed) and `farm_health_reports`, **the one table for
    every Claude report**: `kind` `weekly` (one per farm and week,
    `period_start` = the Monday, column `week_start`) or `monthly` (the farm
    review below), `status` pending / done / failed, `batch_id`, `report`
    JSON, `cost_usd`, `document_id` (its readable copy in `farm_documents`,
    kind `ai_review`, when filed); unique (farm, kind, period). Don't add
    another report or file table: add a `kind`. Report photos are stored as canonical addresses and signed on
    the way out like every other photo.
  - Photos go to Anthropic for this: the privacy policy and `docs/STORE.md`
    say so. Never send names, worker ids or phone numbers in a prompt:
    only the entry's date, kind, field / crop, note (200 characters) and
    the weight typed in.
- **Farm review** (`src/modules/farm-health/farm-review.*`, agreed with the
  owner Dec 2026: "helpful for managers and owners going forward, without
  cluttering the app"): once a month Claude reads **all-time** records
  (harvests, sales, plantings, trees, work entries as totals per crop /
  month; never names of people or buyers) plus every photo note and the
  farm profile's place / state / area and the farm's locality notes
  (`FARM_REVIEW_CONTEXT`, JSON `{ "<slug>": "notes" }`, ≤ 4,000 characters
  each: researched climate, soil, water, local crops, with sources). The
  owner asked: **never assume a region from a state or city name** (Kota's
  Hadoti region is not Jaipur), so the prompt uses only those notes and
  says when advice depends on something unknown; and the farm is young
  and establishing, so low early yields aren't judged as failure. It writes
  a review: headline, **status lights** (`status`: one per area in
  `STATUS_AREAS` order (water, soil, crops, harvests, sales, trees,
  records), `level` good / watch / risk, a ≤ 80-character reason; reviews
  written before Dec 2026 have none), sections (crop health, harvests, sales and prices,
  plantings and trees), **one line per crop** (≤ 120 characters, with a
  verdict), field lines, recommendations, what to plant next season, and
  data gaps. Stored in `farm_health_reports` with `kind` `monthly`
  (`period_start` = the day it was sent; a failed one that day is reused;
  the empty `farm_reviews` table it first had was dropped, Dec 2026). Read with `GET /v1/farm-review` (Owners and Managers:
  `field:write` + `@MembersOnly`); the answer adds the review's `id` and
  `documentUrl` (its PDF in Documents, signed, when filed). **The app shows
  the outcome, never tasks or tips** (Gagan, Dec 2026): a Farm review
  screen (`farm-review.tsx`: headline, the lights, crops grouped by
  verdict, tap for the line, "Full report (PDF)"), reached from More →
  Reports, from one row on Today while the review is new (`FarmReviewRow`,
  hidden once opened on that phone), and from the crop's "Farm review" row
  when a harvest is opened (`harvests.tsx`).
  - **Off unless** `FARM_REVIEW_FARMS` (slugs) and `ANTHROPIC_API_KEY` are
    set. Vercel Cron calls `GET /v1/cron/farm-review` daily (07:30 India
    time) with the `CRON_SECRET`; each run: saves photo answers (shared
    with the weekly report's `collect`) and finished reviews; then, if the
    month has no review yet: (1) sends photos no note exists for yet
    (`FARM_REVIEW_PER_ENTRY`, default 1, per entry, newest first) in one
    batch, (2) once those are in, sends the review as one batch request
    (model `FARM_REVIEW_MODEL`, default `claude-opus-5-5`, effort high),
    (3) saves it on the next run. So a month's review lands by the 3rd.
  - **Soil and water tests** (table `soil_tests`, Dec 2026): one row per
    sample of a lab report (`kind` `soil` | `water` for irrigation water,
    `sample`, optional `zone_id` / `tested_on` / `lab`, `values` JSON as the
    lab gave them, e.g. `{ "ph": 7.56, "ec": 0.9, "oc": 1.53, ... }`,
    `units`, `report` = the lab's notes, `file_name`, `document_id` = the
    lab report's file in `farm_documents`, kind `soil_test` / `water_test`).
    The review reads them
    all; the prompt says to use the lab's own units and optimum ranges, to
    say when two labs disagree, and to weigh water EC against soil texture
    and the irrigation method (drip). No endpoint or app screen yet (rows
    are added with SQL); the files themselves are farm documents, never a
    second file table.
    Kovana: Kisaanmitrr / Shailin Farming Solutions (3 samples, no date or
    units) and KVK Kota, 7 Jul 2026 (4-sample soil average plus irrigation
    water pH 7.45, EC 2.94 dS/m), added Dec 2026.
  - **Spend:** `photo_notes.purpose` is `weekly` or `review`; each has its
    own monthly cap (`FARM_HEALTH_MONTHLY_USD` / `FARM_REVIEW_MONTHLY_USD`,
    default 1.5). A photo the weekly report already looked at is never paid
    for again. Kovana: about $0.50-1 a month (new photos + one review).
  - **By hand** (e.g. the first all-time run): the same endpoint takes
    `?maxUsd=` (this run's limit instead of the monthly cap, at most 40),
    `perEntry=` (1-10) and `force=1` (write again this month); call it with
    the `CRON_SECRET` until it answers `up to date`.
- **Harvest photo → form** (`src/modules/assist`, Gagan, Dec 2026: make
  managers' entry faster). **Behind a switch on the owner's Add harvest**
  (Gagan, Dec 2026: briefly removed for "a simple photo upload", then
  "give the user a toggle… on by default"): "AI fills the form from the
  scale photo", on by default, remembered on the phone; off = a plain
  photo (`worker-app/AGENTS.md`). The API: `GET /v1/assist` → `{ on }`; `POST /v1/assist/harvest-photo`
  (`field:write`, `@MembersOnly`) takes `{ image: base64, mediaType }` (the
  app sends a 1024 px JPEG; at most `MAX_IMAGE_CHARS`, under the 1 MB body
  limit) and answers `{ kg, cropId }`, null for anything Claude isn't sure
  of. The prompt carries only the photo and the farm's active non-tree crops
  (`id | name | local name`), never names; Claude's crop id must be one of
  them (`toHarvestPhotoRead`), and the weight 0–`MAX_KG`, 2 decimals.
  Sonnet 5.5 at low effort, no thinking (`lean`), `max_tokens` 200, JSON schema.
  - **Off unless** `ANTHROPIC_API_KEY` and the farm's slug in `ASSIST_FARMS`
    (unset = `FARM_HEALTH_FARMS`; `""` = off). Production sets
    `ASSIST_FARMS` from `deploy.yml` (`kovana`; repo variable wins), through
    `deploy-env.yml` like `FARM_SIGNUP`. 403 `ASSIST_OFF` otherwise.
  - **Limits:** each request is first counted (an `assist_calls` row with
    its estimated cost, `reserveCall`, so requests sent at once can't slip
    past), then checked: the overall Claude cap (below), `ASSIST_MONTHLY_USD`
    (default 3, all farms), `ASSIST_PER_MINUTE` (6) and `ASSIST_PER_DAY` (60,
    India days) per person, and `ASSIST_FARM_PER_DAY` (200) per farm. Any
    of them: 429 `ASSIST_LIMIT` with a message the app shows, and the row's
    cost becomes 0 (it still counts). After Claude answers the row gets the
    real cost (`settleCall`); a failed call costs 0. The row never holds the
    photo or the words. About $0.005 a photo. Only members with
    `field:write` (Owners, Managers), signed in; inputs are capped
    (`MAX_IMAGE_CHARS`, `MAX_TELL_CHARS`), and the app sends a 1024 px JPEG.
  - Privacy policy and `docs/STORE.md` say harvest photos go to Anthropic
    for this (and crop words, below).
  - **"Tell the app" on Add work** (Gagan, Dec 2026: the voice notes
    workers send; no new integration, only the same Claude key):
    `POST /v1/assist/tell-work` (`field:write`, `@MembersOnly`) takes
    `{ text }` (≤ `MAX_TELL_CHARS` 1,000; the manager speaks with the
    phone keyboard's mic or types, Hindi / English / mixed) and answers
    the work form: `date` (last 30 days, never ahead; the prompt gets
    today's India date), `workerId` (one registered worker who did it
    alone) or `otherWorker` (a name not in the list), `lines` (work type
    id, field id or null, people 1–50, hours each 0.5–12 in half hours,
    2 when not said; at most 10) and `note`. `toWorkRead`
    (`tell-work.logic.ts`) keeps only ids from the farm's own active work
    types, fields and workers. The prompt carries those lists
    (`id | name | local name`; **worker names are sent here**, since the
    manager names them; the privacy policy says so) and the text. Same
    switch, monthly cap and daily limit as the photo (`allowed()` in the
    service; `assist_calls.kind` `tell-work`). About $0.005 a request.
- **Hindi crop names, automatically** (Gagan, Dec 2026: "when I add a new
  crop in English it should automatically also store the Hindi name…
  allow option to override names and description"). `crops.local_name`
  (Hindi name) and `crops.local_description` (the public `description` in
  Hindi) are filled in by `CropsService` on `POST /v1/crops` and
  `PATCH /v1/crops/:id` when left out or empty: the name first from the
  built-in list (`hindiCropName`, `src/modules/crops/hindi-names.ts`, ~200
  common Indian crops, English and Hinglish, plurals too; free, offline),
  else, and for the description, from Claude (`AssistService.cropHindi`,
  `crop-hindi.logic.ts`: only the crop's English name / description are
  sent, an answer must be Devanagari; `assist_calls.kind` `crop-hindi`, same
  switch, caps and limits as the other form help). The save waits at most
  `HINDI_WAIT_MS` (8 s); Claude off, over a limit or failing saves the crop
  without that Hindi (the app then shows English). On PATCH, Hindi is
  redone when its English changes and the Hindi sent is unchanged (or
  left out); Hindi the owner types is kept. No description = no Hindi
  description. Crops a member types on a harvest (`resolveOrCreate`) get
  the built-in list's name only. Add new crops to the list rather than
  relying on Claude.
- **Hindi zone names** (Gagan, Dec 2026: workers couldn't read the
  English field names under "Where?"): `zones.local_name`. `POST /v1/zones`
  and `PATCH /v1/zones/:id` (`setup:write` + `@MembersOnly`) take
  `localName`; left out or empty, `CatalogService` asks Claude
  (`AssistService.zoneHindi`, `zone-hindi.logic.ts`: only the zones'
  English names are sent, an answer must be Devanagari; `assist_calls.kind`
  `zone-hindi`, the form help's switch, caps and limits), waiting at most
  `HINDI_WAIT_MS`; refused or slow saves the zone without. Like crops,
  Hindi is redone on a rename (unless new Hindi is sent), when cleared,
  and for a zone that has none at its next change; typed Hindi is kept.
  `POST /v1/zones/hindi` fills every active zone without Hindi in one call
  (the help's 403 / 429 when off or over a limit) and answers the zone
  list. Work entries' lines carry the zone's `localName`. The app draws
  the worker "Where?" tiles from it (`worker-app/AGENTS.md`).
- **Photos added to a harvest later** (Gagan, Dec 2026: "when I edit a
  harvest why is upload photo not present?"): `PATCH /v1/harvests/:id`
  takes `photos` (same input as create, `ownFarmPhotos`), added after the
  harvest's own (`sortOrder` continues); a photo the harvest already has is
  skipped, so a resent offline fix adds nothing twice. A fix with only
  photos leaves `updatedBy` alone (not an edit of the record, so the
  AppSheet sync keeps it current). The Drive copy and photo feed pick them
  up like any harvest photo.
- **One cap on all Claude spending** (`src/common/ai/ai-spend.ts`, Gagan,
  Dec 2026): `AI_MONTHLY_USD` (default 5) covers every feature together
  (`assist_calls` + `photo_notes` + `farm_health_reports` + `photo_labels`
  costs this month).
  Every Claude call checks it before it is sent, on top of the feature's
  own cap: the assist endpoints, the weekly health batch and the farm
  review (even a by-hand `maxUsd` run). Raising one feature's own cap above
  its default (the December 2026 all-time review at
  `FARM_REVIEW_MONTHLY_USD=15`) raises the overall cap by the same amount
  (`aiMonthlyCapUsd`), so setting it back shrinks both. Last line of
  defence: a spend limit on the key itself in the Anthropic Console (the
  owner sets it). Any new Claude feature must record its cost in one of
  those tables and check `AiSpend.leftSince` before calling (the
  shareable harvest report does, in `assist_calls`).
- **Tasks** (`src/modules/tasks`, Gagan, Dec 2026: "assign a task to a
  specific manager… minimal, no clutter"; he chose several people per task,
  any one of them finishing it for all). Tables `tasks` (title, notes,
  `due_on`, `done_on` / `done_note` / `done_by` / `done_at`; open =
  `done_on` null; `created_by` / `updated_by`, `version`, `client_id`) and
  `task_assignees` (task × profile). "Done" photos are rows of the shared
  `photos` table with `task_id` (cascade with the task); they go to Drive's
  `Daily Work_Images` (`DriveCopyService`, `copy-photos-to-drive.ts`).
  Abilities, never role names: giving tasks to anyone, changing
  (`reopen: true` clears the done part and its photos) or deleting any
  task, and seeing every task need `setup:write` (Owners). **Managers'
  own tasks** (Gagan, Dec 2026): anyone with `field:write` may
  `POST /v1/tasks` for themselves only (no `assigneeIds` = the writer;
  anyone else named is 403 `ONLY_YOURSELF`) and change or delete only
  tasks they wrote (`created_by`; else 403 `NOT_YOUR_TASK`); Owners see
  them like any task. Each view carries `canChange` (Owner, or the
  writer) so the app shows edit / delete / "Open again" only then, and
  `canFinish` (its people, the writer, or an Owner: Gagan, "the creator
  of a task gets all permission on it") for "Done". A task
  can be given only to members whose role has
  `field:write` (`rolesWith`, so Managers and Owners); everyone else with
  `field:read` gets only the tasks given to them (`GET /v1/tasks` →
  `{ data, assignees }`, open ones plus those done in the last `DONE_DAYS`
  30, already in display order (`TASK_ORDER`: open first, soonest day
  first, no day last, newest; then done, latest first), each with `mine`
  and `overdue` (open and past its day in India time, `farmDay`);
  `assignees` only for Owners). `POST /v1/tasks/:id/done` (`field:write`,
  members): `canFinish` (one of its people, whoever wrote it, or an
  Owner; else 403); the day (not after today on
  the farm, compared as India days with `farmDay`), an
  optional note and at least one photo (`ownFarmPhotos`; 400 "Add a photo
  of the finished work." otherwise). The update has `done_on: null` in its `where`, so when two people
  finish at once the first counts and the second's photos are deleted; a
  done task answers as it is (`replayed`), never an error, so a phone's
  waiting entry can't get stuck. Push (`NotificationsService.toPeople`, no
  per-phone switch: these are for them by name, never the person acting):
  "New task" to its people (on create, and to people added later), "Task
  done" to the Owner who wrote it and the other people on it; both open
  `/owner`. App side: `worker-app/AGENTS.md` → Tasks.
- **Weekly top updater** (`src/modules/top-updaters`, Gagan, Dec 2026: "to
  encourage managers or workers to keep making updates… congratulations,
  you made the most updates last week… make it shiny with a golden
  trophy… animation"; then "no competition"). `GET /v1/top-updaters`
  (`field:read`, members and workers) answers last week (India time,
  Monday `from` to Sunday `to`, `lastWeek` in `top-updaters.logic.ts`),
  `me` (the caller's own trophy: `{ id, name, kind, total, counts: { work,
  harvest, sale, photo, tree, planting, task } }`, or null) and the
  winners `workers` / `managers`, **sent only to people who run the farm
  (`setup:write`)**, empty for everyone else: only the winner hears about
  it, nobody is ranked, and there is no list of everyone's counts. Rules:
  - One `$queryRaw` (`TopUpdatersRepository.counts`): entries with a day
    in the week saved before Monday 00:00 IST + `LATE_SYNC_HOURS` (6, for
    phones that sync on Monday morning; after that the week's winners stay
    put), credited to the member who saved it (`created_by`), else the
    worker who saved it. Work entries (a work entry with photos and no
    lines is a photo update), harvests, sales, tree checks, plantings and
    tasks marked done (`done_by`). Edits make no row; deleted entries are
    gone; AppSheet / sheet copies and demo rows (`client_id` `appsheet:`,
    `sheet:`, `demo:`) don't count.
  - **No rewarding spam:** at most one entry per kind, place and day
    counts (`COUNT(DISTINCT (day, place))`; place = work: first line's
    field, photo update: its caption, harvest: crop, sale: crop + buyer,
    tree check: tree, planting: crop + field, task: the task).
  - Two trophies: workers (active ones of the farm) and members whose role
    has `field:write` but not `setup:write` (`racingRoles()`: Managers).
    Owners are never in it. Fewer than `MIN_ENTRIES` (5): no trophy; a tie
    shares it. Computed on each request (one query, ETag), nothing stored.
  - `mine` in the same answer is the caller's own week (`{ total, counts }`,
    null with no entries), for the worker home's "your week" card.
  - **Monday "your week" message to every worker** (Gagan, Dec 2026, "no
    competition": about their own week only, never a comparison). Workers
    sign in with a PIN, so their phones are in their own table,
    `worker_push_devices` (worker, farm, unique token, `cheered_on`): `PUT
    /v1/worker-push` `{ token, platform }` and `DELETE
    /v1/worker-push/:token` (workers only, else 403 `WORKERS_ONLY`; a
    token moves between this table and `push_devices` when another kind of
    sign-in registers it). Vercel Cron calls `GET /v1/cron/weekly-cheer`
    (`CRON_SECRET`) Monday and Tuesday at 09:00 India time
    (`TopUpdatersService.cheer`): one counting query per farm, then each
    active worker's phone not yet sent that week gets "शाबाश Raju! 🙏 /
    पिछले हफ़्ते आपने 20 एंट्री दर्ज कीं (काम 14, फ़ोटो 6)। धन्यवाद 🙏"
    (`cheerMessage`), opening `/home`; a week with no entries sends nothing
    (no nagging). Every phone looked at gets `cheered_on` = the Monday, so
    the Tuesday run (or a retry) only catches phones that missed it.
  - App side: `worker-app/AGENTS.md` → Weekly trophy.
- **App use (Owner-only insights)** (`src/modules/usage`, agreed with the
  owner Dec 2026, to learn how people use the app and make it simpler):
  phones send what people do in batches (`POST /v1/usage`, any signed-in
  caller, workers included, no `@Can`): **screen visits** (`kind: screen`,
  `name` = the Expo Router route such as `owner-add-work` or `tree/[id]`,
  `ms` on the screen, `at` when it opened) and **actions** (`kind: action`,
  `name` = `<verb>:<thing>`: `save:work`, `save:photo`, `save:harvest`,
  `edit:harvest`, `delete:work`, `save:sale`, `edit:tree`…, with the
  `screen` it was done on), plus `platform` and `appVersion`. Names match
  `USAGE_NAME` (lower-case route / action names only): **never send typed
  text, names, notes or photos**. Table `usage_events` (who: `user_id` or
  `worker_id`; unique `(farm_id, client_id)` so a resent batch adds nothing
  twice). Events dated more than a day ahead or older than
  `USAGE_LATE_DAYS` (30) are dropped; each batch prunes the farm's events
  older than `USAGE_KEEP_DAYS` (365). `GET /v1/usage?days=` (Owners only:
  `setup:write` + `@MembersOnly`) is two `GROUP BY` queries: per person
  (last used, active days in India time, screens, actions, minutes) and per
  kind + name + screen (count, people, minutes), so forms' "opened → saved"
  is the screen's visits vs the save action done on it. For deeper analysis
  later, query `usage_events` directly (it has every event). The privacy
  policy and `docs/STORE.md` say this is kept (Product interaction,
  Analytics).
- **Today in one request** (`src/modules/today`, Gagan, Dec 2026: "make it
  minimalist, fast"): `GET /v1/today` (`field:read` + `@MembersOnly`) answers
  everything the owner's Today tab shows that isn't in the records copy:
  `date` (the farm's India day, `farmDay`), `month` (`harvestKg`; `hours`,
  null without `hours:read`), `day` (`hours`, `kg`, `people`: each person's
  hours and kg today, most hours first, `todayPeople` in `today.logic.ts`;
  an email label shows the part before @), `tasks` (as `GET /v1/tasks`,
  null without `field:write`) and `photos` (the newest `TODAY_PHOTOS` (8)
  of the photo feed: `PhotoFeedService.feed(ctx, {}, limit)`) and
  `updates` ("Latest updates", Gagan, Dec 2026: "I want latest updates to
  show first. Tasks are long running"; `toUpdates` in `today.logic.ts`):
  the newest `TODAY_UPDATES` (8) things of the last `UPDATE_DAYS` (7) farm
  days, newest entry day first, then by when they happened. Each is
  `{ id, kind, date, at, title, by, amountInr, photo, entryId, photoKind }`
  with `kind` `sale` (needs `sales:read`; "Tomato to Hotel Shree" / "at
  market" / "walk-in", rupees), `harvest` ("Okra · 12 kg", first photo),
  `work` (today only, one line: the people with hours and the total, from
  the labour report, timed by the newest work entry saved today),
  `photo` (one line per work entry / planting / tree check in the photo
  feed; harvest photos stay on their harvest), `task-done` and `task-new`
  (from the tasks answer, so only with `field:write`: a task shows when it
  is given or done, never just for being open, so long tasks take no room).
  `photo` is never a video or voice note (`isVideoPath`). It reads 8 recent
  sales, 8 harvests, the newest work entry and 20 feed photos besides the
  rest. It calls the existing services (harvest and labour reports,
  activities, sales, tasks, photo feed) in one `Promise.all`, so their
  rules stay in one place; it replaced six separate requests on every
  Today open.
- **Planting checks** (`src/modules/plantings/planting-check.logic.ts`,
  Gagan, Dec 2026: managers forget to log what they planted, or to close a
  planting once it is fully harvested). `GET /v1/today` answers
  `plantings: { unlogged, check }` (people with `field:write`, else null;
  `PlantingsService.nudges`, two queries in `plantingSignals`):
  - `unlogged`: crops harvested in the last `UNLOGGED_DAYS` (30) that no
    planting covers (none growing, and none sown before the latest harvest
    and finished after it), latest harvest first.
  - `check` ("Still growing?"): growing plantings whose crop has had
    harvests since sowing but none for `HARVEST_GAP_DAYS` (28), or none at
    all `NO_HARVEST_DAYS` (150) after sowing; the longest quiet first.
    Harvests come in many pickings, so a planting stays quiet while they
    continue (4 weeks, not 3: greens like coriander are cut every 2-3 weeks
    and brinjal slows in the cold). Harvests have no field, so a crop's
    harvests count for all its plantings.
  - Tree crops (category `TREE`, or any crop with tagged trees, e.g. guava)
    are never asked about.
  - Answers go through `PATCH /v1/plantings/:id`: `status: FINISHED`, or
    `stillGrowing: true`, which sets `plantings.growing_checked_on` (the
    farm day) and quiets the check for `STILL_GROWING_QUIET_DAYS` (30). Sent
    alone (or with photos) `stillGrowing` is not an edit: `updatedBy` stays
    unset, so the AppSheet sync keeps updating that planting.
  - Never create or close plantings automatically (Gagan chose nudges: a
    wrong guess would spoil the season's records).
- **Planting photos** (Gagan, Dec 2026: an optional photo with every
  planting and every change of its status): `POST /v1/plantings` takes
  `photos` as before, and `PATCH /v1/plantings/:id` takes `photos` too,
  added after the planting's own (`ownFarmPhotos`; old ones stay), with
  the caption "Finished", "Still growing" or "Update" unless one is sent.
  They are rows of the shared `photos` table, so they reach the photo feed
  and Drive's `Plantings_Images` like any planting photo.
- **Photo feed** (`src/modules/photo-feed`; videos come along as items like photos, the app knows them by address): `GET /v1/photo-feed` merges
  photos from `activity_photos`, `harvest_photos` and `photos` (plantings,
  tree checks) in one `Promise.all`, newest day first, 30 days by default.
  Only photos the app can show: rows with source `GOOGLE_DRIVE` (AppSheet
  harvest photos the import couldn't copy keep a Drive page link, not an
  image) are left out (`SHOWABLE` in the repository), or they'd be blank tiles.
  A **photo update** is a work entry with photos and no lines (the create
  accepts description, lines or photos); its field travels as each photo's
  caption, shown as "where" in the feed. Each item has `takenAt` (when the
  photo was taken, null when unknown), `savedAt`, `latitude` / `longitude`;
  a day's photos are ordered by `takenAt ?? savedAt`.
- **Photo labels and search** (same module, Gagan, Dec 2026: "should we
  label them? so it's easy to search when I show"; they picked labels that
  fill themselves in, search, stars, "Fix label" and AI crop names). Every
  feed item carries `crop`, `cropBy` (`entry` | `ai` | `person`), `places`,
  `starred`. **The rules live in one SQL fragment**, `labelled(farmId)` in
  `photo-labels.repository.ts`, used by the feed, search, albums and the AI
  run, so they can't disagree. Crop: a person's fix (also "no crop"), else the
  entry's own (harvest, planting, tree), else Claude's, else the zone's main
  crop (`cropBy` `entry`). Places: a person's pick, else the entry's zones,
  else the zone its caption names.
  - Table `photo_labels` holds only what the entry can't say: a person's or
    Claude's crop, a picked place, the star, `looked_at` / `cost_usd`. Key
    `(farm_id, kind, photo_id)`, `kind` = the photo's table (`work`
    `activity_photos`, `harvest` `harvest_photos`, `record` `photos`), like
    `photo_notes`: no foreign key to the photo, so a deleted photo's row is
    just never joined. Never copy an entry's crop into it, and fixing a
    label never changes the entry.
  - `GET /v1/photo-feed/search` (`toTerms`, `photo-search.logic.ts`): each
    word must match (starts-with) a crop (English, Hindi, alias), a place, a
    month / year, or the entry's words (type, note, who, "harvest"…). Keyset
    cursor. `GET …/albums` and `PATCH …/:id/labels`: see `README.md`. All
    three members only (`PATCH` with `field:write`).
  - **Claude names the crop in work photos** (`PhotoAiService`; the other
    kinds already know theirs): Vercel Cron `GET /v1/cron/photo-labels` at
    06:15 and 09:15 India time. Each photo is looked at once
    (`looked_at`), up to `PHOTOS_PER_RUN` (400) and `RUN_MS` (45 s) a run,
    `PHOTOS_PER_ASK` (8) per request with the 1280 px copy (already made, so
    no originals are read) and the crop list; saved after every request, so
    a cut-off run resumes. Only a crop on the list and only when sure (null
    otherwise). A person's fix always wins and is never overwritten. Sent:
    date, work type, place, note (200 characters) and crop names; never who
    took it. Skips videos, voice notes and photos whose crop is known.
    Off unless `ANTHROPIC_API_KEY` and the farm in `PHOTO_LABEL_FARMS`
    (unset = `ASSIST_FARMS`, else `FARM_HEALTH_FARMS`); caps
    `PHOTO_LABEL_MONTHLY_USD` (default 2) and the overall one. About $0.005
    a photo.
- **When and where each photo was taken** (the owner measures plant growth
  by photo date): the three photo tables have `taken_at`, `latitude`,
  `longitude` (null = unknown). Every photo input extends `PhotoMetaInput`
  (`src/common/utils/photo-meta.dto.ts`: `takenAt` ISO 8601 with zone,
  `latitude`, `longitude`); `ownFarmPhotos` runs `photoMeta`, which drops
  dates before 2000 or more than a day ahead, and a place unless both
  halves came (0,0 too); repositories save rows with `photoColumns`
  (`src/common/utils/photos.ts`). The phone reads these from the photo's
  EXIF before shrinking it (shrinking drops EXIF), see `worker-app/AGENTS.md`.
  The entry's own date (work / harvest / check day) is separate and stays.
  AppSheet photos are camera originals with EXIF: the imports date each
  photo they upload (`exifFromJpeg`, `scripts/import/exif.ts`, a small
  dependency-free JPEG EXIF reader; a date with no zone is taken as
  `+05:30`), and `npm run photos:dates` (GitHub Actions → "Tools (run by hand)" → photo-dates,
  on demand, dry run by default) fills in photos stored before that, reading
  the first 256 KB of each original. It only sets dates still unknown.
- **Crops** (`src/modules/crops`): harvests, sales, plantings, trees and
  fields point at a crop by id, so never copy a crop's name into a record.
  Owners and Managers (`field:write`, `@MembersOnly`) add, rename and
  remove crops (`POST/PATCH/DELETE /v1/crops`; `GET /v1/crops?all=true`
  lists hidden ones too with `uses`, a count of records). A rename keeps the
  old name as an alias (`crop_aliases`) so the AppSheet sync and typed names
  still find the crop instead of creating a duplicate. Remove deletes only
  an unused crop; one with records is hidden (`active: false`: left out of
  pickers, old records keep it) and can be shown again. An unused crop that
  is deleted while still in AppSheet comes back on the next daily sync.
  `GET /v1/crops` gives each active crop `recentHarvests` (the farm's
  harvests in the last `RECENT_DAYS` 30 days, a filtered `_count` in the
  same query): a count only, so workers, who see just their own entries,
  still get the busy crops first in the harvest picker.
  Hindi names and descriptions are filled in automatically (see Hindi
  crop names above). Each crop's id (BigInt, never reused) is its identity; the name is only
  a label, and `crops (farm_id, name)` is unique only so the list has no
  duplicates. A crop has optional `notes` (the owner's own remarks:
  variety, seed source…, up to 2000 characters, empty string clears) and
  public `description` / `shelfLifeDays` / `stockOverride` (see Public API
  → Availability). Only
  the members' manage answers (`?all=true`, POST, PATCH; `MANAGE` select
  in `crops.repository.ts`) carry them: the pickers' `GET /v1/crops`, the
  records copy, the public API and the demo-farm copy never do.
  The app screen is More → Lists → Crops (`worker-app/src/app/crops.tsx`);
  every owner crop picker also has an inline "+ New crop".
- **Best months per crop** (Gagan, Dec 2026: "make it clickable per crop
  so we know which months are most productive"):
  `GET /v1/reports/harvest-months` (`field:read`, on `HarvestReportsController`;
  workers get only their own, like the other reports) is one `GROUP BY`
  crop × year × calendar month (`HarvestsRepository.monthGroups`), turned
  by `toHarvestMonths` (`harvest-months.logic.ts`) into `{ since, years,
  crops }`: every crop with any harvest, most kilograms first, twelve
  `months` each (`weightKg`, `count`, `years` split), and `best`: the
  months that gave at least `BEST_SHARE` (half) of the crop's top month,
  biggest first, at most `BEST_MAX` (3). The API picks them; the app only
  draws them. Logged harvests only (the baseline has no dates). `since` is
  the first month with any harvest, so the app can show earlier months as
  "no records" rather than zero. App side: `worker-app/AGENTS.md` → Harvest.
- **Crop prices by month** (Gagan, Dec 2026: "track market price per kg
  for each crop to keep track which season gives good price… minimalistic,
  less is more"; he chose the Best-months layout over curves):
  `GET /v1/reports/sale-prices` (`sales:read`, on `SalesReportsController`)
  is one `GROUP BY` crop × year × calendar month over the farm's own sales
  with both kilograms and rupees (`SalesRepository.priceGroups`: sum of
  amount, sum of kg, count, lowest and highest ₹/kg of one sale), turned by
  `toSalePrices` (`sale-prices.logic.ts`) into `{ since, years, crops }`:
  each crop's all-time `perKg` (total ₹ ÷ total kg) and `kg`, most kg
  first, twelve `months` (`perKg` null with no sale, `kg`, `count`, `low` /
  `high`, `years` split) and `best`: months whose price is at least
  `BEST_SHARE` (90%) of the crop's top month, at most `BEST_MAX` (3).
  Months with under `THIN_KG` (1 kg) sold are `thin`: shown faint and never
  best (one 0.2 kg sale shouldn't name a season). Sales without kilograms
  are left out. **Prices only**: never expenses, costs or profit beside
  them (Gagan doesn't want managers to see expenses next to sales).
  App side: `worker-app/AGENTS.md` → Money.
- **Shareable harvest report** (`src/modules/harvest-share`, Gagan,
  Dec 2026: "share a report of selected duration for harvest… beautiful…
  use AI to generate report image… cap on 10 reports per week"). Gagan
  chose "Claude writes, the server draws the card" over an image model:
  image models garble digits and Hindi, need a new key and cost ~10× more.
  `POST /v1/reports/harvest-share` `{ from, to, photos? }` (`field:write` +
  `@MembersOnly`: Owners and Managers; farm days, `to` not after today,
  at most `MAX_RANGE_DAYS` 366) answers `{ url, from, to, title, headline,
  highlights, weightKg, ai, photos, cached, left, perWeek }`; `GET` the same path answers
  `{ perWeek, used, left, resetsAt, ai }`. `GET .../saved` lists kept
  reports and `DELETE .../saved/:id` (204) removes one with its picture
  (below). Steps (`HarvestShareService`):
  - **Numbers from the database only:** three queries at once: the range's
    crop × month groups and the all-time ones (`HarvestsRepository.monthGroups`,
    exported from `HarvestsModule`) and the kilograms of the same number of
    days just before (`weightBetween`); `toShareFacts` makes totals, crop
    shares, every month of the range, `inSeason` (the crop's all-time best
    months fall in the range) and `previousKg` (null unless records reach
    back to the previous period's month). No harvests: 400 `NO_HARVESTS`,
    nothing counted.
  - **Saved reports, reused** (Gagan, Dec 2026: "if someone is requesting
    the same date range it should return the same report and not query
    AI… store them in the app so I can access it to download again"):
    each report is kept as a `farm_health_reports` row (the one table for
    Claude reports) with `kind` `harvest-share:<to>:photos|plain`
    (`cacheKind`) and `period_start` = `from`, so each range and photo
    choice keeps its latest report; `report` JSON holds `v`
    (`CACHE_VERSION`: bump it when the card changes), `key`, `from`, `to`,
    `madeOn` and the answer. `cost_usd` there is 0: the cost stays on the
    report's `assist_calls` row (the overall AI cap adds both tables).
    `key` (`cacheKey`) is a sha256 of everything on the card: the facts
    (every number, crop and month, the farm name), the AI model (none =
    plain words) and, with photos, the photos offered to Claude. The
    queries a report needs anyway run first (the cached row and, with
    photos, the photo rows join their `Promise.all`); when the saved `key`
    matches, that answer comes back with `cached: true`: no AI call, no
    new picture and **not counted** in the week's 10. A new or changed
    harvest or photo in the range, or the AI switch, changes the key, so
    the report is made again (counted), replaces the row and its old
    picture is removed from storage. A report is kept only when it is what
    the farm would get every time: not plain words because Claude failed
    or the budget ran out while AI is on, and not after a photo step that
    failed (Claude or storage errors); "no photo good enough" is kept.
    `GET /v1/reports/harvest-share/saved` (same permission) lists them,
    latest first, at most 100 (`{ id, from, to, title, headline, weightKg,
    photos, ai, url, madeOn }`); the pictures stay in storage and their
    links are signed fresh with every list, so an old report can always be
    opened and shared again. `DELETE .../saved/:id` removes the row and
    the picture (only a path in `<farm>/reports/harvest/`).
  - **Weekly cap per farm:** each report is an `assist_calls` row with
    `kind` `harvest-report` (`REPORT_KIND`), reserved before the check
    (with the estimated Claude cost) so reports asked for at once can't
    pass together; more than `HARVEST_SHARE_PER_WEEK` (default 10, 0 = off)
    since Monday 00:00 India time (`weekStart`) is 429 `REPORT_LIMIT` and
    the row is deleted. If drawing or storing fails after Claude answered,
    the row keeps its cost as `harvest-report-failed` (outside the count).
  - **Claude's words** (`storyRequest` / `toStory` in
    `harvest-share.logic.ts`): only when the farm has the form help on
    (`ASSIST_FARMS` + `ANTHROPIC_API_KEY`, `assistConfig`), the overall cap
    (`AiSpend.leftSince`) and `ASSIST_MONTHLY_USD` (shared with assist,
    same table) allow. The prompt is the facts as short lines (farm name,
    period, totals, crops with Hindi names, months; never people, buyers or
    prices) and says to use only those numbers. Sonnet at low effort,
    `max_tokens` 400, JSON schema `{ title, headline, highlights }`; each
    field is checked for length (`LIMITS`) and replaced by `plainStory`
    (always true to the facts) when missing or too long; Claude off, over
    budget or failing also gives `plainStory` (`ai: false`). About $0.003
    a report.
  - **The best photos** (`photos: true`, `harvest-share.photos.ts`; Gagan,
    Dec 2026: "pick some of the best pictures… I don't want bad
    pictures… option to attach or not"): only when Claude's words are
    allowed (same switch and budgets), run alongside them. The range's
    harvest photos in our storage (`harvestPhotos`: never Drive links,
    videos or voice notes, newest 300) → `pickCandidates`: at most 3 a
    crop, one per harvest first, crops taken in turns by kilograms, at
    most `MAX_CANDIDATES` (12) → their 400 px tiles (`PhotoSizesService`,
    exported from `UploadsModule`; one that can't be shrunk is skipped) go
    as base64 to **Claude Haiku** (`HARVEST_SHARE_PHOTO_MODEL`, default
    `claude-haiku-5-5`, effort low, JSON `{ best: [numbers] }`), which
    picks at most `MAX_PICKS` (3) good to share and leaves out blurry,
    dark, scale-display, paper and face photos, or picks none (`toPicks`
    keeps only real numbers). The picks are drawn from the 1280 px copy
    (the tile when that fails). Claude failing or nothing usable: no
    photos, the report still comes (`photos: 0`). Reserved with
    `pickEstimateUsd`, settled with the real cost of both calls in the
    same `assist_calls` row: about $0.0005 more a report (12 tiles ≈ 4,000
    tokens at Haiku's $0.10 / M), plus ~1 MB of storage egress. The prompt
    has only crop names and days, never people.
  - **The picture** (`harvest-share.card.ts`): an SVG 1080 px wide (green
    band with farm, title and dates; big total with a "+42% vs previous
    76 days" chip; headline; the picked photos side by side with "Okra ·
    12 Dec" captions (`photoSlot`: one wide, or two or three; each read
    with sharp after `photoFormat`, cut to its place and embedded as a JPEG
    `data:` image); top crops with Hindi names and bars, the
    in-season ones dark; a bar per month when the range has two or more;
    highlights; footer "Summary written with AI" when it was), drawn to PNG
    by **sharp** (librsvg + Pango). Fonts travel inside the code
    (`fonts.data.ts`: Mukta Regular / Bold with Devanagari and one static
    Fraunces instance, subset, gzipped, base64; how they were made is in
    `fonts.ts`, licence `FONTS-OFL.txt`): `useCardFonts` writes them and a
    fontconfig file to the temp folder and sets `FONTCONFIG_FILE` before
    the first draw, because Vercel's functions have no fonts. resvg was
    tried first and misplaced Hindi vowel signs: check a card with Hindi
    crop names after any change to the drawing. Stored with
    `UploadsService.saveFile` under `<farmId>/reports/harvest/<YYYY-MM>/`
    (about 100-200 KB each, at most 10 a farm a week); the answer's
    canonical address is signed on the way out like any photo, so the link
    works about a week. Nothing else keeps the report.
  - Privacy policy and `docs/STORE.md` say harvest totals, and with
    photos on small copies of harvest photos, go to Anthropic for this. App side: `worker-app/AGENTS.md` → Harvest.
- **Pre-tracking baseline:** `crops.baseline_kg` holds kilograms each crop
  gave before harvests were logged one by one (Kovana: 365.9 kg over 18
  crops, from `prisma/seed.ts`; the same numbers as `Harvest.BASELINE` in the
  kota-farm-website repo's `js/harvest/config.js`). `GET /v1/reports/harvest`
  adds them only to an all-time report (no `from`) for members: in
  `totals.weightKg` (also shown alone as `totals.baselineKg`) and, grouped
  by crop, in each crop's group (`count` stays logged entries). Dated
  periods, other groupings' groups and workers never include it. This is
  why the app's All Time total matches the website's Harvest Meter while
  the AppSheet Harvest tab alone is ~366 kg less.
- **Push notifications** (`src/modules/notifications`; task news to named
  people is `toPeople`, see Tasks): Owners and Managers
  get "New harvest" / "New sale" on their phones when someone else's entry
  reaches the server (so an entry saved offline notifies once it syncs).
  `HarvestsService.create` / `SalesService.create` call
  `NotificationsService.newHarvest` / `newSale` only for a newly saved row
  (an offline retry that returns the existing row is not news; AppSheet
  imports and demo data write with Prisma directly and never notify).
  Who: members whose role has `field:write` (harvests) or `sales:write`
  (sales), found with `rolesWith()` in `permissions.ts` (never a role name),
  minus the person who added it, and only phones with that switch on. One
  query (`NotificationsRepository.tokensFor`), then Expo's push service
  (`expo-push.ts`, 100 per call; `EXPO_ACCESS_TOKEN` sent if set) and
  phones Expo reports `DeviceNotRegistered` are deleted. Sending runs after
  the answer (`runLater` in `background.ts`: `waitUntil` from
  `@vercel/functions`) and never fails or slows a save; errors go to Sentry.
  Phones register with `PUT /v1/push-devices` (table `push_devices`: one
  row per Expo token, per-phone `harvests` / `sales` / `expenses` switches, moves to
  whoever signs in on that phone, deleted with the profile) and
  `DELETE /v1/push-devices/:token` on sign-out. Not farm-scoped: a person
  in two farms hears about both. Phones need push credentials on Expo:
  an APNs key (iOS) and FCM V1 (Android), see `worker-app/AGENTS.md`.
  **Expense news** (Gagan, Dec 2026: "notification as soon as an update
  made in expense"): `ExpensesService` calls
  `NotificationsService.expenseChanged` after every add (not a retry),
  fix and delete in the app: "New expense" / "Expense changed" / "Expense
  deleted", body `₹1,500 · Fuel · <note, 60 characters> · to pay · by Ajay`
  (`expenseMessage`; category names in `EXPENSE_CATEGORY_LABELS`), opening
  `/expenses?expense=<id>` (`/expenses` for a delete). Topic `expenses`
  (`push_devices.expenses`, default on), to roles with `sales:write`
  (Owners and Managers, who are the only ones who see expenses). The daily
  copy of the expense sheet writes with Prisma and never notifies.
- **Market sales** (Gagan, Dec 2026: "whether worker goes out to sell
  stuff; otherwise all entries coming as walk-in"): `sales.market`
  (boolean, default false). A sale is to a buyer on the list
  (`customerId`), at a market (`market: true`), or else a walk-in at the
  farm. A market sale never has a buyer: `SalesService` refuses both at
  once (400, message `MARKET_NO_BUYER`), `PATCH` with `market: true` clears the
  buyer, and picking a buyer turns `market` off. Views carry `market`; the
  sales report by customer puts them under `customer:market` "Market"
  (walk-ins stay `customer:none`). The app's buyer chips are Walk-in ·
  Market · buyers (`buyerLabel` in `worker-app/src/lib/records/summary.ts`
  names a sale's buyer everywhere). The AppSheet import never sets it.
- **Farm expenses** (`src/modules/expenses`, Gagan, Dec 2026: "only
  manager or owner should have access"). Table `expenses` (`spent_on`
  date, `amount_inr`, `category`, `notes`, `paid` (false = still to pay),
  `client_id`, `created_by` / `updated_by`, `version`); bills are rows of
  the shared `photos` table with `expense_id`. **A bill can be a PDF
  invoice** (Gagan, Dec 2026: "sometimes we have to upload PDF files as
  invoice"): `POST /v1/expenses/upload` (`ExpenseUploadDto`,
  `EXPENSE_FILE_TYPES` = PDF or a photo) signs
  `<farmId>/expenses/<YYYY-MM>/<uuid>.<ext>`; the file's name travels as
  the photo row's `caption`, and each view's bill carries `pdf`
  (`isPdfPath`) so the app opens it instead of drawing an image.
  `/v1/photos` answers 404 for a PDF with `&w=` (sharp never reads one)
  and redirects without it. No new column. Every endpoint, reading
  too, is `sales:write` + `@MembersOnly` (Owners and Managers; never a
  Viewer, Admin or worker): `POST/GET /v1/expenses`, `PATCH/DELETE
  /v1/expenses/:id` (If-Match, `noteDeletion('expense')`),
  `GET /v1/reports/expenses?groupBy=category|month` (one `GROUP BY`,
  amount and unpaid), and `GET /v1/expenses/export.csv[?from&to&category]`
  (every expense, oldest first, a page at a time with `forEachPage`;
  English category names, paid yes/no, who entered / edited, bill links
  signed for a week, the id), so the data can always be taken out (Gagan:
  "if I have to migrate to another db or export to files"). The nightly
  database backup (`backup.yml`) has the table like every other; bills in
  our bucket are in the weekly photo copy except `<farm>/expenses/appsheet/`
  (copies of the sheet's `Expense_Images` Drive folder). Categories are `EXPENSE_CATEGORIES`
  (`expense-categories.ts`; the app keeps the same keys in
  `worker-app/src/lib/records/expenses.ts`): the first eight are the app's
  tiles, `setup` / `advice` / `land` / `farming` come from the sheet.
  Bills never go to the farm's Drive photo folders
  (`/uploads/drive-original` answers 404 for them, the nightly copy skips
  `expense_id`). The records copy carries them (below).
  **The expense Google Sheet stays the owner's source too** ("Kaushik Farm
  Expense Report", tab `Expense`: Task, Description, Category, Expense,
  Date, Service Status, Payment Status, Comments, File). **Only the
  Expense tab is ever read** (Gagan, Dec 2026: "I don't want bank transfer
  sheet visible"): the Bank Transfer and Roles tabs must never be imported,
  stored or shown in the app; `readTabRows(file, 'Expense')` is the one
  read, and the downloaded workbook stays on the runner (no artifact). `npm run import:expenses`
  (`scripts/import-expenses.ts`, plan in `scripts/import/expenses.ts`)
  copies every row as an expense, `clientId = sheet:expense:<row number>`,
  from the "AppSheet import" workflow with `what: expenses` (repo
  variables `EXPENSE_SHEET_ID` and `EXPENSE_IMAGES_FOLDER_ID`; the service
  account needs Viewer on the sheet and the `Expense_Images` folder).
  **Not daily any more** (Gagan, Dec 17 2026: "Only in the app from now
  on"): the first copy ran that day (201 expenses, 16 bills), then the
  sheet became a read-only archive and the scheduled `all` run left
  expenses out. Don't put it back in the daily run; running it by hand
  would update sheet rows nobody edited in the app and delete ones gone
  from the sheet. Rules: CANCELLED rows, rows with no
  amount and the total row are skipped; amounts like "₹1,200/-" or
  "500+700" are read; a date the sheet doesn't have (or a day/month with
  no year) is taken from the row above and the note says so; the category
  is mapped from the sheet's Category plus words (`categoryOf`); paid
  unless the payment says otherwise or the service is PENDING; Task,
  Description and Comments become the note. Bills: AppSheet
  `Expense_Images/…` files are shrunk and uploaded under
  `<farm>/expenses/appsheet/`, Drive file links become `GOOGLE_DRIVE`
  photo rows (opened in Drive). Rows changed in the sheet are updated
  unless someone edited the expense in the app (`updatedBy` set); rows
  gone from the sheet are deleted, never more than 20% of them in one run
  (then the job warns and fails). Prints counts only. Views carry
  `fromSheet`. Kovana, Dec 2026: 188 rows → 182 expenses (₹1.86 crore).
  Not yet: the PDFs in `Expense_Files_` are only named in the note.
- `GET /v1/records` gives the owner phone one copy of sales, customers,
  plantings, trees, checks, crops and zones (and expenses for those with
  `sales:write`, members only); each section follows the same
  permission as its own list endpoint and is empty otherwise. Planting and
  tree-check photos carry `takenAt` (with `url`, `caption`), so the Trees
  dashboard dates growth photos by when they were taken.
  **Delta sync:** the answer's `at` (taken before the queries) goes back as
  `?since=`; then only rows with `updatedAt` after `since` minus
  `SINCE_OVERLAP_MS` (2 min, for saves still running and clock skew) come
  back (checks by `createdAt`; trees also when a check was added), with
  `deleted: { sales, plantings, expenses }` ids and `full: false`. Crops and zones
  are always whole. A `since` older than `FULL_SYNC_AFTER_DAYS` (60, must
  stay below `DELETIONS_KEEP_DAYS`), none, or a section hitting
  `SNAPSHOT_LIMIT` gives the whole copy with `full: true` (the phone then
  replaces what it had). Tree checks have no `updatedAt`, so an AppSheet
  edit to an old check shows up at the phone's next full copy (the app asks
  for one at least daily).
- **Self-serve farm setup** (`src/modules/farm-setup`, the base for offering
  the app to other farms). `POST /v1/farms` (`JwtAuthGuard` only: the caller
  has no farm yet) makes a farm in one transaction: the caller's profile
  (upsert), the farm with `created_by`, an Owner membership, the starter work
  types (`starter.ts`, Kovana's ten with Hindi names and icons) and any
  `fields` / `crops` names sent (trimmed, duplicates dropped). The short
  name (`slug`) comes from the name (`slugify`, `-2`, `-3`… when taken, one
  retry on a race) and never changes: the public API and the demo farm use
  it. Limits: `MAX_FARMS_PER_PERSON` (3, counted by `farms.created_by`) and
  `FARM_SIGNUP=off` closes it (403; `GET /v1/farms/signup` says so, and the
  app's new-farm screen then shows only how to get invited). Production
  sets it off from `deploy.yml` (repo variable `FARM_SIGNUP=on` reopens)
  until Sign in with Apple is added (`docs/STORE.md`). A new farm is never public: only
  `PUBLIC_FARMS` slugs answer the public API. `GET/PATCH /v1/farms/profile`
  (`FarmAccessGuard`; read: members, write: `setup:write`) keeps the farm's
  profile: `area` + `area_unit` (`acre` | `hectare`), `place` (village or
  town, district), `state`, `country`, `latitude` / `longitude` (both or
  neither), `timezone` (checked with `Intl`). Zones (`zones.area`) take a
  size in the farm's unit. The profile select (`FARM_PROFILE_SELECT`) never
  includes `created_by`. Not done yet: one email in several farms (below),
  farm logo, choosing which farms are public from the app.
- **Farm definition** (Gagan: everything about the farm is stored once and
  the app reads it from there). Three parts, all `setup:write` to change:
  - **Zones** are the named areas inside the farm (Native forest, Food
    forest, Okra Field…): the existing `zones` table, one level, now with a
    `description` (500 chars, empty clears) besides `area`. The app calls
    them Zones everywhere (the screen used to say "Fields"; route
    `/fields` kept). Work, plantings, trees, infrastructure and documents
    point at a zone by id.
  - **Infrastructure** (`src/modules/farm-definition`, table `farm_assets`,
    `GET/POST/PATCH /v1/farm-assets`): tubewells, tanks, ponds, pumps,
    drip / sprinkler / pipeline, shade nets, polyhouses, fencing, solar…
    (`ASSET_KINDS` in `kinds.ts`; the app keeps the same lists in
    `worker-app/src/lib/farmKinds.ts`, keep them in step). Each has a
    `kind`, unique `name`, optional `zoneId`, `sourceId` (the water source
    feeding an irrigation system; another item on the farm, never itself),
    `working`, `details`, `installedOn`; hidden (`active: false`), never
    deleted. Listing is open to anyone on the farm (workers too) so Add work
    can offer them later.
  - **Documents** (table `farm_documents`, `/v1/farm-documents`, whole
    controller `setup:write` + `@MembersOnly`: Owners only): land records,
    leases, certificates, soil and water tests… (`DOCUMENT_KINDS`; one
    table for every kind of farm document, so new kinds are added there
    rather than as new tables; `ai_review` is a farm review Claude wrote,
    which the app never offers in its kind picker), each a file in the private
    `farm-photos` bucket under `<farmId>/documents/` (`POST
    /v1/farm-documents/upload` signs the upload: PDF, JPEG, PNG, WebP,
    HEIC), with `title`, `kind`, `expiresOn`, `datedOn` (the date written
    on the paper itself; null = unknown), `zoneId`, `assetId`, `notes` (the
    app shows it as the document's summary), `createdBy`. The list is
    newest first by `datedOn`, else the day it was added, and each item
    carries that as `date` (`byDocumentDate`, Gagan, Dec 2026: "sort
    document by date, clearly show date"). A create only takes a `url` in that farm's documents folder
    (400 "Documents must be uploaded through the app"). Answers carry signed
    `/v1/photos` links like photos do (the onSend hook). DELETE (204)
    removes the record and then the file (`UploadsService.removeFile`; a
    failed file delete is only wasted space, never an error). The list of
    items takes `ShowHiddenDto` (`?all=true`).
    **Files given outside the app** (lab reports sent on WhatsApp, a report
    Claude wrote) are filed the same way by `npm run documents:file`
    (`scripts/file-staged-documents.ts`, Actions → "Tools (run by hand)" → file-documents,
    dry run by default): an operator puts each file in a short-lived
    `staged_documents` table with SQL (layout in the script): the bytes, or
    a URL to an AES-256-GCM encrypted copy plus its key (e.g. a throwaway
    branch, deleted afterwards; never commit a file in the clear, this repo
    is public), and the job uploads it under
    `<farmId>/documents/`, adds the `farm_documents` row (with the staged
    `dated_on` and `zone_id`, a zone of that farm only, when given), sets
    `document_id` on the `soil_tests` / `farm_health_reports` rows named,
    deletes the staged row and drops the table once empty.
  - **What is planted in a zone** (table `zone_plants`, `GET /v1/zone-plants[?zoneId=]`,
    `field:read`; Gagan, Dec 2026, for the Miyawaki forest: "make them easy
    to understand, what are their properties"): one row per species
    planted in a zone, not per tree (tagged trees stay in `trees`): `name`
    as the nursery wrote it (unique per zone), `localName` (Hindi),
    `englishName`, `scientificName` (null when not identified; "(likely)"
    when the local name was matched by us), `count` planted, `layer`
    (`PLANT_LAYERS` in `kinds.ts`: canopy, tree, sub_tree, shrub; the
    Miyawaki layers), `heightM` (usual grown height), `growth`
    (`PLANT_GROWTH`: fast, medium, slow), `uses`, `about` (one plain
    sentence), `plantedOn`, `source`, `sortOrder`. Read only for now: rows
    are added with SQL like soil tests; the app shows them on Field → Trees
    (`worker-app/AGENTS.md`). Kovana: zone "Miyawaki Forest", 33 species,
    1,416 saplings from the Rao Jodha Desert Rock Park nursery (Mehrangarh
    Museum Trust, Jodhpur; gate passes 961 and 962 of 19 Oct 2026, filed in
    Documents with that zone), added Dec 2026.
  Not done yet: picking a tubewell or irrigation system on Add work; PDFs
  for farm documents on phones (the app has `expo-document-picker` since
  the expense invoices build, so `documentFile.ts` could use it), so phones
  add documents as photos and PDFs go through the web app.
- Invites are per farm (`user_invites.farm_id`), but an email can only be
  invited to one farm at a time (`email` is unique). An invite is deleted
  once it becomes a membership (`POST /v1/auth/login-event`), so another
  farm can invite the same person later (left behind, it answered "already
  invited to another farm" for ever). Old invites without a
  farm join the first farm made (Kovana) only, never other farms.
- The website's `/app/` (kota-farm-website repo) logs in with its own
  cookie, not a Supabase token, so it can't call this API yet.
