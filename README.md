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

All paths are under `/v1`. Swagger docs at `/docs` when running locally (hidden on the live API unless `API_DOCS=on`).

**Errors** all look the same:

```json
{ "statusCode": 403, "error": { "code": "ROLE_CANT", "message": "Your role can't do this. Ask an Owner if you need it." }, "requestId": "bom1::…" }
```

`message` is one readable string; validation errors add `details` (one entry per problem, code `VALIDATION`). Branch on `code`, never on the wording: the status's default (`BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL`…) or a specific one from `ERROR_CODES` in `src/common/http/api-error.ts`.

**Lists** (`/activities`, `/harvests`, `/sales`) are newest first, `limit` 1–500 (default 50). By default they answer a bare array; add `paged=true` to get `{ data, nextCursor }` and pass `nextCursor` back as `cursor` for the next page (null = no more). Reports are added up by the database over every matching row, and CSV exports include every row: neither has a cap.

**Deletes** answer 204 with no body (crops answer 200 `{ removed: 'deleted' | 'hidden' }`, since that tells you which happened). **Hidden entries:** every list that hides turned-off entries (crops, customers, fields, work types) takes `?all=true`. **Offline retries:** a create that repeats a saved `clientId` answers the saved row with the header `Idempotent-Replayed: true`; a worker repeating someone else's `clientId` gets 409 `CLIENT_ID_TAKEN`.

**Edit conflicts:** work entries, harvests, sales, customers, plantings, trees and expenses carry a `version` that goes up on every change. Send it back as `If-Match: <version>` on PATCH; if someone changed the record since, nothing is saved and the answer is 409 `EDIT_CONFLICT`. Without `If-Match` the edit applies as before.

**Syncing the records copy:** `GET /records` answers `at`; send it back as `?since=<at>` to get only what was saved, changed or deleted since (`full: false`, `deleted: { sales: [ids], plantings: [ids], expenses: [ids] }`). Replace rows by id and drop the deleted ones. When the answer says `full: true` (no `since`, one older than 60 days, or too many changes), replace the whole copy.

**App version:** the app sends `X-App-Version` (from `worker-app/app.json`) and `X-App-Platform`. With `MIN_APP_VERSION` set on the API, older apps get 426 `APP_TOO_OLD` ("please update"); calls without the header are never refused.

**Which farm:** members send `X-Farm-Id`. It may be left out by someone in exactly one farm; someone in several gets 400 `PICK_FARM`.

### Public API (websites and partners)

Read-only, no sign-in, any website may call it from a browser (CORS `*`), cached 5 minutes. Only farms in `PUBLIC_FARMS` (default `kovana`) answer; any other slug is 404. Display fields only: never notes, people, customers, prices or settings. Its own docs, with every answer's shape and the error envelope, are always served: https://kovana-farm-api.vercel.app/v1/public/docs (JSON: `/v1/public/docs-json`; the committed copy is `docs/public-openapi.json`, which CI keeps in step and only lets grow).

**Partner keys (optional):** a partner site can send `X-Api-Key: <key>` to get its own, higher rate limit (3,000 a minute instead of 300 per address); a key never unlocks more data. A wrong, revoked or other farm's key is 401 `BAD_API_KEY`. Make one with `npm run partner:key -- --farm kovana --name <site>` (printed once; only its hash is stored), list with `--list`, stop with `--revoke <id>`.

| Method | Path | Returns |
|--------|------|---------|
| GET | `/public/farms/:slug` | `{ slug, name, timezone, trackingSince }` (first logged harvest date) |
| GET | `/public/farms/:slug/harvest-summary?groupBy=crop\|month&from&to` | `{ groupBy, from, to, totals: { weightKg, count, baselineKg }, groups: [{ key, label, weightKg, count }] }`; all time (no `from`) includes the pre-tracking baseline (Kovana: 365.9 kg) |
| GET | `/public/farms/:slug/harvests?from&to&limit&cursor` | `{ data: [{ id, date, crop: { id, name, category }, weightKg, grade, photos: [{ url, caption }] }], nextCursor }`, newest first; `limit` 1–200 (default 50); pass `nextCursor` back as `cursor` (opaque; an old bare-id cursor still works) |
| GET | `/public/farms/:slug/crops` | `{ data: [{ id, name, localName, category, description }] }` (crops in use) |
| GET | `/public/farms/:slug/availability` | `{ asOf, data: [{ crop: { id, name, category }, localName, description, status, manual, shelfLifeDays, lastHarvestDate, photo }] }`: what's for sale today, `status` `AVAILABLE` \| `LOW` \| `UNAVAILABLE` (never kilograms or sales); forest trees left out; `manual` when the owner set it by hand |
| GET | `/public/farms/:slug/trees` | `{ data: [{ id, tag, crop, zone, health, taggedDate, checks: [{ id, date, photos: [{ url, caption, takenAt }] }] }] }`, by tag, checks newest first; no notes |

### App endpoints (sign-in required)


| Method | Path | Who | Purpose |
|--------|------|-----|---------|
| GET | `/health` | anyone | uptime check |
| GET | `/health/ready` | anyone | checks the database too (503 if unreachable) and says `driveCopy: on/off`; deploys smoke-test it |
| POST | `/auth/login-event` | member | record the current user's login |
| GET | `/auth/me` | member | current profile + recent logins |
| DELETE | `/auth/me` | member | delete my account: Google sign-in, profile, invite and farm access (409 if I'm a farm's only Owner); records stay with the farm |
| PUT | `/push-devices` | member | register this phone for notifications (`{ token, platform, harvests?, sales?, expenses? }`, Expo push token) or change its switches; returns `{ token, harvests, sales, expenses }` |
| DELETE | `/push-devices/:token` | member | stop notifications to this phone (sign-out) |
| PUT | `/worker-push` | workers only (403 `WORKERS_ONLY` for members) | register this worker's phone for the Monday "your week" message (`{ token, platform }`); returns `{ token, platform }` |
| DELETE | `/worker-push/:token` | workers only | stop the weekly message to this phone (sign-out), 204 |
| GET | `/farms` | member | my farms with my role and permissions (for the farm switcher and hiding screens) |
| GET | `/farms/signup` | any Google sign-in | `{ open }`: whether new farms can be set up (`FARM_SIGNUP=off` closes it; off in production while the iOS app is invite-only) |
| POST | `/farms` | any Google sign-in | set up a new farm (name, optional area / unit / place / state / map pin / time zone, `fields`, `crops`); caller becomes Owner, starter work types added; same shape as one `/farms` entry. 3 farms per person; `FARM_SIGNUP=off` turns it off |
| GET | `/farms/profile` | member | the farm's name, short name, time zone, area + unit (`acre`/`hectare`), place, state, country, map pin |
| PATCH | `/farms/profile` | `setup:write` | change the profile (null clears a value; the short name never changes) |
| GET | `/crops` | worker, member | crops with Hindi names and `recentHarvests` (farm-wide harvests in the last 30 days, so pickers put busy crops first); `?all=true` (members): hidden ones too, with `active`, `uses` and `notes` |
| POST, PATCH | `/crops`, `/crops/:id` | `field:write`, members | add a crop; rename (old name kept as alias; records link by id), Hindi name and `localDescription` (left out or empty: filled in from the English, by the built-in list or Claude; redone when the English changes and the Hindi was left as it was), category, `notes` (empty string clears), public `description` (empty clears), `shelfLifeDays` (1–365, null clears), `stockOverride` (PATCH: `AVAILABLE` \| `OUT_OF_STOCK` \| null = automatic), hide/show (`active`) |
| DELETE | `/crops/:id` | `field:write`, members | deletes an unused crop, hides one with records: `{ removed: 'deleted' \| 'hidden' }` |
| POST, GET | `/harvests` | add: `field:write`; list: `field:read` | add a harvest (offline-safe `clientId`) / list (workers see their own) |
| GET | `/harvests/farm?days=` | `field:read` (workers too) | everyone's harvests of the last `days` farm days (1–7, default 2), newest first, at most 200: crop, kg, grade, who, photos, `mine`; never notes. Read only, so workers can see a picking someone else already saved |
| PATCH, DELETE | `/harvests/:id` | `field:write` (workers: own entry, 24 h after saving) | fix or delete a harvest; PATCH `photos` adds photos after its own (one it already has is skipped) |
| GET | `/harvests/export.csv` | `field:read` | harvest spreadsheet |
| GET | `/reports/harvest?groupBy=crop\|month\|grade\|worker` | `field:read` | kilograms by group; all time (no `from`, members) adds each crop's pre-tracking `baseline_kg` to the total and crop groups (`totals.baselineKg`) |
| GET | `/reports/harvest-months` | `field:read` | each crop's kilograms per calendar month, all time (split by year), with its `best` months (≥ half the top month, at most 3); `since` = first month with any harvest; workers get their own |
| GET | `/reports/harvest-share` | `field:write`, members | shareable harvest reports this week: `perWeek` (10), `used`, `left`, `resetsAt` (Monday India time), `ai` |
| POST | `/reports/harvest-share` | `field:write`, members | `{ from, to, photos? }` → a shareable PNG card of that range's harvests (`url`, signed) with Claude's `title` / `headline` / `highlights` (plain words when Claude is off) and, with `photos: true`, up to 3 harvest photos Claude picked (`photos` = how many); the same days with unchanged records answer the saved report (`cached: true`, no AI, not counted); 429 `REPORT_LIMIT` past 10 a farm a week, 400 `NO_HARVESTS` |
| GET | `/reports/harvest-share/saved` | `field:write`, members | the farm's saved harvest reports, latest first: `id`, `from`, `to`, `title`, `headline`, `weightKg`, `photos`, `ai`, `url` (signed fresh), `madeOn` |
| DELETE | `/reports/harvest-share/saved/:id` | `field:write`, members | delete a saved harvest report and its picture (204) |
| **Sales** | | | |
| POST, GET | `/sales` | add: `sales:write`; list: `sales:read` | add a sale (crop, kg, ₹, customer or `market: true`; offline-safe `clientId`) / list |
| PATCH, DELETE | `/sales/:id` | `sales:write` (members only) | fix or delete a sale |
| GET | `/reports/sales?groupBy=crop\|month\|customer` | `sales:read` | rupees and kilograms by group (by customer: `customer:market` "Market", `customer:none` "Walk-in") |
| GET | `/reports/sale-prices` | `sales:read` | each crop's price per kg (rupees ÷ kilograms of sales that have both) per calendar month, all time (split by year, lowest and highest sale), months under 1 kg `thin`, and its `best` months (≥ 90% of the top non-thin month, at most 3); prices only |
| GET, POST | `/customers` | list: `sales:read`; add: `sales:write` | buyers A–Z (`?all=true` includes turned-off) / add one |
| PATCH | `/customers/:id` | `sales:write` | rename, change contact (phone) or location, turn off |
| **Expenses** (Owners and Managers only) | | | |
| POST, GET | `/expenses` | `sales:write` (members only) | add an expense (`spentOn`, `amountInr`, `category`, `notes`, `paid`, bill `photos`; offline-safe `clientId`) / list (`?category=`, `paged=true`) |
| PATCH, DELETE | `/expenses/:id` | `sales:write` (members only) | fix (`If-Match`) or delete an expense |
| POST | `/expenses/upload` | `sales:write` (members only) | signed upload for one bill: a PDF invoice or a photo (`{ contentType }`) |
| GET | `/expenses/export.csv` | `sales:write` (members only) | spreadsheet download: every expense, oldest first (`?from=&to=&category=`) |
| GET | `/reports/expenses?groupBy=category\|month` | `sales:write` (members only) | rupees spent and still to pay by group |
| **Plantings and trees** | | | |
| POST, GET | `/plantings` | add: `field:write`; list: `field:read` | add a planting (crop, zone, method, seed/saplings, photos; offline-safe) / list (workers see their own) |
| PATCH, DELETE | `/plantings/:id` | `field:write` (members only) | fix, mark finished, or delete; `stillGrowing: true` answers Today's "still growing?" check (alone it is not an edit); `photos` adds photos with any change (captioned Finished / Still growing / Update) |
| GET | `/trees` | `field:read` | tagged trees with health and last check date |
| POST | `/trees` | `field:write` (members only) | tag a tree (e.g. S-048; offline-safe with `clientId`) |
| PATCH | `/trees/:id` | `field:write` (members only) | change tag, species, zone, health |
| GET, POST | `/trees/:id/checks` | list: `field:read`; add: `field:write` | a tree's checks / add one (photos, notes, health; offline-safe) |
| GET, POST | `/tasks` | list: `field:read`; add: `field:write` (members only; not an Owner: only for themselves) | tasks an Owner gives to Managers, or a Manager writes for themselves: `{ data, assignees }` (Owners: every task and who they can give one to; others: theirs), open ones and those done in the last 30 days / add (title, notes, `assigneeIds` (left out: the writer), optional `dueOn`; offline-safe); each task has `mine`, `overdue`, `canChange` |
| PATCH, DELETE | `/tasks/:id` | `field:write` (members only; an Owner, or whoever wrote it) | change title, notes, people, due day, or `reopen: true` / delete |
| POST | `/tasks/:id/done` | `field:write` (members only; one of its people, whoever wrote it, or an Owner) | mark done with `doneOn`, `note`, `photos`; the first one counts, a repeat answers the task as it is |
| GET | `/records` | `sales:read` or `field:read` | one-trip copy for the phone: sales, customers, plantings, trees, tree checks, crops, zones, expenses (Owners and Managers only) (sections you can't see come back empty); `?since=<at>` answers only changes and deleted ids |
| **Workers** | | | |
| POST | `/worker-auth/device` | anyone | farm join code (or `farm` slug for farms in `WORKER_OPEN_FARMS`, default `kovana`) → farm name + workers to pick from (`phoneEnd` only with a code, `sms`) |
| POST | `/worker-auth/login` | anyone | join code (or open farm's `farm` slug) + worker + PIN → worker token |
| GET | `/worker-auth/me` | worker, member | who this token is |
| PATCH | `/worker-auth/me` | worker | `{ name }`: the worker changes their own name (409 if another worker has it) |
| POST | `/worker-auth/code` | anyone | join code (or open farm's `farm` slug + the worker's typed `phone`, which must be the saved one: 400 TYPE_PHONE / WRONG_PHONE) + worker → counts a sign-in code request (limits) and answers the number the owner saved, for Firebase to text: `{ phone, sentTo, expiresAt, resendAfterSeconds }`; 400 NO_PHONE, 429 CODE_LIMIT, 503 SMS_OFF |
| POST | `/worker-auth/code-login` | anyone | join code + worker + Firebase ID token (after the code was typed) → worker token; 401 BAD_PHONE_TOKEN / CODE_EXPIRED |
| POST | `/worker-auth/google` | Google token | Google sign-in for a worker whose Gmail an owner added (or who linked it) → worker token; 403 if not linked |
| POST | `/worker-auth/link-google` | Google token + `workerToken` | "Link Google" after a PIN login |
| POST | `/worker-auth/renew` | worker | a fresh worker token (same shape as login) for one that still works; the app calls it in the background so workers stay signed in |
| GET, POST | `/workers` | list: `team:read`; add: `team:write` | list / add workers (name + PIN + optional `permissions`, optional `email` for Google sign-in) |
| POST | `/workers/invite` | `team:write` | People & roles → Worker: give a worker a Gmail for Google sign-in (`email` + existing `workerId` or `name`; a new name adds a worker with no PIN). Never duplicates a worker; 409 if the Gmail has a member role on the farm |
| PATCH | `/workers/:id` | `team:write` | rename, reset PIN, deactivate (logs them out) |
| GET | `/workers/join-code` | `team:write` or `field:write` (not Viewer) | the farm code phones are set up with (`code` null if none yet) |
| POST | `/workers/:id/preview` | `setup:write`, members only | Owner's "View as Worker": a read-only one-hour login as this worker (`preview: true`); every change made with it is 403 `PREVIEW_ONLY` |
| POST | `/workers/join-code` | `team:write` | replace the farm code (the old one stops working) |
| **Work log** | | | |
| GET | `/zones`, `/activity-types` | worker, member | pick-lists (`?all=true` includes hidden ones; the older `?includeInactive=true` still works) |
| POST, PATCH | `/zones`, `/activity-types` | `setup:write` | edit pick-lists (zones take an optional `area` in the farm's unit, a `description` and a Hindi `localName`, written by Claude when left out) |
| POST | `/zones/hindi` | `setup:write` (members) | Hindi names for every active zone that has none, in one Claude call; answers the zones |
| **Farm definition** | | | |
| GET | `/farm-assets/kinds` | worker, member | the infrastructure, water-source, irrigation, document and plant layer / growth kinds with labels |
| GET | `/farm-assets` | worker, member | infrastructure (tubewells, tanks, drip, shade nets…) with zone and water source (`?all=true` includes hidden ones) |
| POST, PATCH | `/farm-assets`, `/farm-assets/:id` | `setup:write`, members | add / edit / hide an item (`kind`, `name`, `zoneId`, `sourceId` for what feeds an irrigation system, `working`, `details`) |
| GET | `/zone-plants` | `field:read` | what was planted in each zone (e.g. the Miyawaki forest), one row per species: name as the nursery wrote it, Hindi / English / scientific name, count, layer, grown height, growth, uses, one plain line (`?zoneId=` for one zone); read only, rows added with SQL |
| POST | `/farm-documents/upload` | `setup:write`, members | signed upload URL for a document file (PDF or photo) |
| GET, POST | `/farm-documents` | `setup:write`, members | Owners' documents (land records, leases, certificates…): `title`, `kind`, `url` from the upload, `expiresOn`, `zoneId`, `assetId`, `notes`; file links are signed |
| PATCH, DELETE | `/farm-documents/:id` | `setup:write`, members | edit; delete removes the record and its file (204) |
| POST | `/activities` | `field:write` | record work: `description` and/or `lines`; members may set `workerId` (a worker on the farm) or `otherWorker` (a temporary hire's name, not a registered worker) |
| GET | `/activities` | `field:read` | recent entries (workers see only their own) |
| GET | `/activities/export.csv` | `field:read` | spreadsheet, one row per line |
| PATCH | `/activities/:id` | `field:write` (workers: own entry, 24 h after saving) | fix a work entry: `activityDate`, `description` (null clears), `lines` (replace all); it must keep a description, a line or a photo |
| DELETE | `/activities/:id` | `field:write` (workers: own entry, 24 h after saving) | delete a wrong work entry (lines and photos go with it) |
| GET | `/reports/labour?groupBy=` | `hours:read` | labour-hours by `zone`, `crop`, `activityType`, `worker`, `month` |
| POST | `/usage` | any signed-in caller (members and workers) | a batch of up to 200 screen visits / actions from the phone (`{ events: [{ id, kind, name, screen?, ms?, at }], platform?, appVersion? }`), 204; resent ids are skipped |
| GET | `/usage?days=` | `setup:write`, members (Owners) | app use for the last `days` (default 30): per person (last used, active days, screens, actions, minutes) and per screen / action (count, people, minutes) |
| GET | `/farm-health?week=` | `field:read`, members | the weekly farm health report Claude writes from the photos (latest, or the week starting that Monday), the weeks that have one, and `on` (reports written for this farm) |
| GET | `/assist` | `field:write`, members | `{ on }`: whether Claude's form help (harvest photo, Tell the app, Hindi crop names) is on for this farm |
| POST | `/assist/tell-work` | `field:write`, members | body `{ text }` (≤ 1,000 characters, Hindi / English) → `{ date, workerId, otherWorker, lines[{ activityTypeId, zoneId, workerCount, hoursEach }], note }` for the work form, ids only from this farm, null / left out when unsure; nothing saved but the cost |
| POST | `/assist/harvest-photo` | `field:write`, members | body `{ image (base64), mediaType }` → `{ kg, cropId }` read from a harvest photo (scale + produce), either null when unsure; nothing saved but the cost (off unless `ANTHROPIC_API_KEY` + the farm in `ASSIST_FARMS`). The app sends one when the owner's Add harvest switch "AI fills the form" is on (default) |
| GET | `/cron/farm-health` | Vercel Cron (`CRON_SECRET`) | daily job: collect photo answers, write Monday's report, send new photos (off unless `FARM_HEALTH_FARMS` + `ANTHROPIC_API_KEY`) |
| POST | `/uploads/photo` | field:write | signed URL to upload a photo or short video to Supabase Storage (videos: 403 `VIDEO_LIMIT` past `VIDEO_MONTHLY_MB` a month) |
| POST | `/uploads/drive-original` | field:write | one-file ticket to send a saved photo's full-size original to the farm's Google Drive (503 `DRIVE_OFF` when not set up) |
| GET | `/photo-feed?from&to&kind&zoneId` | field:read (workers: own photos) | latest photos from work entries (incl. photo updates), harvests, plantings and tree checks, newest day first; default the last 30 days, at most 200 (`more` when there are older ones in the range); each photo has `takenAt` / `latitude` / `longitude` when known. Each also carries its labels: `crop`, `cropBy` (`entry` / `ai` / `person`), `places`, `starred`. Every create that takes `photos` accepts these per photo too |
| GET | `/photo-feed/search?q&cropId&zoneId&month&starred&cursor` | field:read, members | photos of any age by label, newest day first, 60 a page: every word of `q` must match (crop or place in English or Hindi, month, year, work type, who, note); `{ items, total, nextCursor }`, `total` on the first page only |
| GET | `/photo-feed/albums` | field:read, members | what there is to browse: `crops` and `places` with a count and a cover (most photos first), `months`, `starred: { count, covers }` |
| PATCH | `/photo-feed/:id/labels` | field:write, members | fix a photo's label or star it: `{ cropId?, zoneId?, starred? }`, `id` as in the feed (`work:12`); `cropId: null` = no crop, `zoneId: null` = the entry's own place; the entry itself never changes |
| GET | `/today` | field:read, members | the owner's Today tab in one answer: `date` (India), `month` (`harvestKg`, `hours`: null without hours:read), `day` (`hours`, `kg`, `people` by person, most hours first), `tasks` (as `GET /tasks`; null without field:write), `photos` (the latest 8 of the photo feed), `updates` ("Latest updates": up to 8 sales, harvests, today's work, photo updates and tasks given or done from the last 7 days, newest first; sales need sales:read, tasks field:write) and `plantings` (`{ unlogged, check }`: crops harvested in the last 30 days with no planting logged, and growing plantings with no harvest for 28 days or none at all after 150; null without field:write) |
| GET | `/top-updaters` | field:read (members and workers) | last week's top updaters (India time, Monday `from` to Sunday `to`): `workers` and `managers` winners (`{ id, name, kind, total, counts: { work, harvest, sale, photo, tree, planting, task } }`; at most one entry per kind, place and day counts; none under 5; ties share; Owners only, else empty), `me` (the caller's own trophy or null) and `mine` (the caller's own week, `{ total, counts }`, null with no entries). No ranking of the rest |
| GET | `/photos?p&e&s[&w]` | anyone with a signed link | opens one private farm photo: 302 to a 10-minute storage link, or with `w=400` / `w=1024` / `w=1280` (WebP) / `w=1600` the image itself, shrunk to that size (cached by phones and Vercel's edge until the link expires); API answers carry these links |
| **People (Google sign-in)** | | | |
| GET | `/people` | `setup:write` | everyone with Google access and their role, unused invites, the roles and what each may do |
| POST | `/people/invites` | `setup:write` | invite a Google email to this farm with a role; role `worker` (+ optional `name`) gives the Gmail to a worker instead |
| PATCH, DELETE | `/people/invites/:id` | `setup:write` | change or cancel an invite; role `worker` moves it to a worker |
| PATCH, DELETE | `/people/:id` | `setup:write` | change a person's role / remove their access (you can't stop being an Owner yourself); role `worker` moves them to a worker (linked or made) and ends their member access |
| POST | `/people/:id/preview` | `setup:write`, members only | Owner's "View as" one person (e.g. one Manager): a read-only one-hour login as that member on this farm (`token`, `expiresAt`, `member: { id, name }`, `role`, `permissions`, `preview: true`); only farm-scoped GETs accept it, every change is 403 `PREVIEW_ONLY`; not yourself (400) |
| PATCH | `/people/workers/:workerId` | `setup:write` | give a worker with a Gmail a member role: their Gmail is invited with it and the worker is turned off |

**Who can do what.** Each person gets one fixed role; there is no per-person
tick list. A role is a short list of abilities on five areas, Read or Write
(Write includes Read), all defined in one place
(`src/common/auth/permissions.ts`, mirrored by the app's `src/lib/permissions.ts`):

- `field`: work log, harvests, photos, plantings, trees, tree checks, crops
- `sales`: sales and customers
- `team`: workers (add, PINs, farm code)
- `hours`: the labour-hours report
- `setup`: people and roles, farm profile, zones, infrastructure, documents, work types

| Role | Field | Sales | Workers | Hours | Setup |
|---|---|---|---|---|---|
| Owner | Write | Write | Write | Read | Write |
| Manager | Write | Write | Read | Read | |
| Admin (office; stored `office`) | | | Write | Read | |
| Viewer | Read | Read | Read | Read | |
| Worker (PIN) | Write, own entries only | | | | |

The app shows a screen only to people who can read it, and its buttons only
to people who can write it. Workers never fix or delete others' entries
(`@MembersOnly()`). Old stored roles are read as today's: `admin` is Owner
(which is why the office role is stored as `office`), `supervisor` is
Manager. Per-person lists saved by older versions are ignored.

**Members** log in with Google (Supabase JWT). **Workers** have no email: a
farm phone is set up once with the farm's join code, then each worker taps
their name and types their PIN (6 digits; older 4-digit PINs still work until
an owner replaces them). Five wrong PINs lock that worker for 15 minutes, and
each lock in a row lasts twice as long, up to a day. Changing a PIN or deactivating a worker logs them out everywhere.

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
`farm_memberships.role` (`owner`, `manager`, `office` (shown as Admin) or
`viewer`; old rows say `admin` = Owner and `supervisor` = Manager); the old
`permissions` column is no longer read for members;
PIN-logged-in workers have the role `worker` and the worker preset (Field write).
Endpoints go through `FarmAccessGuard` (`src/modules/access`), which
authenticates either kind of token, fixes the farm, works out the caller's
permissions and checks `@Can(...)`.

## Deploy (Vercel)

Step-by-step in [DEPLOY.md](DEPLOY.md): Supabase, the database migration,
adding workers (`npm run worker:add`), and two Vercel projects from this
repo (the API at the root, the worker app in `worker-app/`).
GitHub Actions deploys them with the Vercel CLI (`deploy.yml` for `main`,
`preview.yml` for pull requests); Vercel's own Git deploys are off.

The Docker image (`Dockerfile`) still works for any other host.

## Tests

```bash
npm test            # unit tests
npm run test:cov    # + coverage; fails below 100% lines/branches/functions
npm run typecheck
```

Unit tests live in `test/unit`, use no database, and mock Prisma. CI
(`.github/workflows/ci.yml`) runs typecheck, build and coverage on every push.
