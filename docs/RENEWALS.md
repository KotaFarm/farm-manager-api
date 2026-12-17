# Renewals: running a year without maintenance

Everything that can expire, run out or switch itself off, what watches it,
and what only the owner can do. Audited Dec 10 2026.

**How you hear about it:** GitHub Actions → "Renewals"
(`.github/workflows/renewals.yml`, `scripts/ci/renewals.mjs`) runs every
Monday 09:00 India time. When anything is broken or within its warning
window it adds the item "renewals" to the one issue for problems,
**"Kovana app needs attention"** (`scripts/ci/alert.mjs`), which mentions
`@gaganmani90` (so GitHub emails you, once, not every week) with a table of
what to do, and removes it once all is fine. The run itself stays green. After fixing something, Actions → Renewals → Run
workflow re-checks at once.

## What the weekly check does by itself

| Item | How |
|------|-----|
| Scheduled jobs staying on | GitHub turns off `schedule:` workflows in a public repo after 60 days with no commit (backup, AppSheet sync, uptime, deploy catch-up, reviewer farm, this check). The job re-enables every workflow through the API, which resets that clock. |
| Supabase access token | Calls the Management API; 401 = expired or revoked. `supabase-settings.yml` (after every deploy) adds the item "supabase-token" to the same issue at once and skips its checks, instead of failing every run. |
| Supabase project not paused | Project state must be `ACTIVE_HEALTHY` (free projects pause after 7 days unused; the 15-minute Uptime check reads the database, so it shouldn't happen). |
| Supabase server key | Reads the `farm-photos` bucket with `PROD_SUPABASE_SERVICE_ROLE_KEY`. |
| Vercel token | `GET /v5/user/tokens/current`: refused, or its `expiresAt` within 30 days. |
| Expo token | `meActor` on Expo's API. |
| Apple distribution certificate + App Store profile | Read from the Expo project's iOS credentials; warns 30 days ahead. |
| Google service account key | Signs in to Google with it (AppSheet sync, photo shrink). |
| HTTPS certificates | `kovana-farm-api.vercel.app`, `kovana-farm-app.vercel.app`, `kotaearth.com`: Vercel renews them itself ~30 days ahead, so ≤ 14 days left means renewal is stuck (usually DNS moved away). |
| `kotaearth.com` registration | Expiry date from the .com registry (RDAP); warns 45 days ahead. |
| Dates a person keeps | `.github/renewals.json` (`what`, `date`, `warnDays`, `how`): Apple membership, store rules. Edit that file to add or change one. |

## Do once now (only the owner can)

1. **New Supabase access token, never expiring** (the "Supabase settings"
   workflow fails with 401 since Dec 9 2026 because the old one expired).
   supabase.com/dashboard/account/tokens → **Generate new token** → name
   `github-actions`, **Expires: Never** → copy. Then
   github.com/KotaFarm/farm-manager-api/settings/secrets/actions →
   `SUPABASE_ACCESS_TOKEN` → **Update secret** → paste. Re-run Actions →
   "Supabase settings". Delete the old token on the Supabase page.
2. **Apple Developer Program: switch on automatic renewal.**
   developer.apple.com/account → Membership details. If the membership
   lapses the app is removed from the App Store and push stops. Put the
   renewal date in `.github/renewals.json` (`date`, `YYYY-MM-DD`) so the
   check warns 45 days before.
3. **kotaearth.com: auto-renew on at the registrar** (its DNS is Google
   Cloud DNS, so the registration is with Google Domains' successor,
   Squarespace, not Vercel). The check shows the real expiry date.
4. **Anthropic Console: auto-reload credits and a monthly limit.** When
   credits run out the farm health report, farm review and "AI fills the
   form" stop (the app itself keeps working; `AI_MONTHLY_USD` caps our own
   spend at $5).
5. **Google Cloud billing (Firebase project `kovana-1ea88`)**: keep a valid
   card and the budget alert. SMS sign-in codes stop if billing fails.
6. **Expo and Vercel tokens**: nothing to do unless the check says so. If
   you ever replace one, pick "no expiration".

## Already safe for a year (nothing to do)

- **Hosting**: Vercel Hobby, Supabase Free, Sentry, GitHub Actions on a
  public repo have no end date. `*.vercel.app` certificates renew themselves.
- **Supabase pausing**: Uptime reads the database every 15 minutes and the
  backup every night.
- **Backups**: nightly database, weekly photos, every photo also in the
  farm's Google Drive (`AGENTS.md` → Monitoring and backups).
- **Android**: the upload key on Expo is valid for decades; Play App Signing
  holds the release key. The Play service account key on Expo (internal
  testing uploads) never expires unless an organisation policy says so; if
  uploads start failing, make a new JSON key for the same service account
  and replace it on Expo (`docs/STORE.md` → Automatic internal testing).
- **Push**: the Apple Push key (.p8) never expires; the FCM V1 key doesn't
  either unless an organisation policy says so.
- **Logins**: workers' tokens renew themselves; owners' Google sessions
  refresh.
- **Dependencies**: Dependabot opens weekly update PRs (minor and patch)
  and security fixes. They wait for someone to merge them; nothing breaks
  if they wait.

## Dates in the next 12 months

| When | What | Needed for |
|------|------|-----------|
| ~late Apr 2027 | App Store requires builds from the newest Xcode | a **new** iPhone build only: upgrade the Expo SDK first. Installed apps and over-the-air updates keep working. |
| Aug 31 2027 | Google Play requires new uploads to target the newest Android (expected API 37) | a **new** Play upload only, same as above. The installed app stays listed while it targets API 36. |
| ~Dec 2 2027 | Apple distribution certificate and App Store profile (made Dec 2 2026) end | a new iPhone build only; `npx eas-cli@latest credentials -p ios` on a Mac makes new ones. The check warns from early November. |
| renewal date | Apple Developer Program membership | everything on iPhone: keep auto-renew on. |
| 90 days after each build | TestFlight builds expire | only testers on TestFlight; App Store installs don't expire. |
