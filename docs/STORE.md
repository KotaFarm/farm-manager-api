# App Store and Google Play: what to fill in

Everything the store forms ask for, in one place. Keep it in step with the app:
if the app starts keeping new data, update this file **and**
`worker-app/public/privacy.html` in the same change.

## Links

| What | Value |
|------|-------|
| Privacy policy URL | https://kovana-farm-app.vercel.app/privacy.html |
| Account deletion (Play asks for a web link) | https://kovana-farm-app.vercel.app/privacy.html#delete |
| Support URL | https://kovana-farm-app.vercel.app |
| Contact email | gaganmani90@gmail.com (also in the Contact section of `privacy.html`). Use it as the support / contact email on both store pages. |

## Listing

- **Name:** Kovana Farm
- **Subtitle (iOS, 30 chars):** Farm work, harvests, photos
- **Category:** Business (secondary: Productivity)
- **Short description (Play, 80 chars):** Record daily farm work, harvests and photos. Works offline, English and Hindi.
- **Description:**

  > Kovana Farm is the daily record book for a natural farm.
  >
  > Workers sign in with the farm code and their PIN, tap what they did, where
  > and for how long, and add photos of the harvest, soil or crop. Everything
  > saves on the phone first and sends itself when there is signal, so a field
  > with no network is never a problem. Labels are in English and Hindi.
  >
  > Owners and managers sign in with Google and see today on the farm: who
  > worked, hours, kilograms harvested, the latest photos, sales, tasks and
  > plantings that need a check. They give each other tasks, add workers,
  > reset PINs and choose what each person may see.
  >
  > The app is for farms that use it with their team; a farm owner sets up
  > each account.

- **Keywords (iOS):** farm,harvest,labour,workers,attendance,agriculture,organic,crop,photos,hindi
- **Screenshots:** iPhone 6.9" (1320 × 2868) and Android phone. Show: worker
  home, Add work, Photo update, owner Today, Field → Photos. `supportsTablet`
  is `false`, so no iPad screenshots are needed.
- **Age rating:** 4+ / Everyone (no objectionable content, no user-to-public sharing).

## Apple: App Privacy ("nutrition label")

Tracking: **No** (no ads, no cross-app tracking, no data brokers).

| Data type | Collected | Linked to the person | Used for |
|-----------|-----------|----------------------|----------|
| Name | Yes | Yes | App functionality |
| Email address | Yes | Yes | App functionality |
| Phone number (customers' numbers an owner types in Sales; a worker's mobile number an owner adds for sign-in codes by SMS) | Yes | Yes | App functionality |
| Photos | Yes | Yes | App functionality |
| Videos (short clips on entries, with their sound) | Yes | Yes | App functionality |
| Audio data (voice notes of up to 30 s that workers record on an entry instead of typing a note) | Yes | Yes | App functionality |
| Precise location (work entries and photos, only while in use) | Yes | Yes | App functionality |
| Other user content (work, harvest and sales records, farm expenses with bill photos and PDF invoices, notes, the farm's profile: name, area, place, zones, infrastructure, and farm documents Owners upload) | Yes | Yes | App functionality |
| User ID | Yes | Yes | App functionality |
| Device ID (push notification address, Owners, Managers and workers who allow notifications) | Yes | Yes | App functionality |
| Crash data | Yes, if `EXPO_PUBLIC_SENTRY_DSN` is set | No | App functionality |
| Product interaction (screens opened, time on them, saves / edits / deletes; seen only by the farm's Owner, kept a year) | Yes | Yes | Analytics |

Not collected: contacts, health, financial info, browsing or search history,
purchases, advertising data.

Read aloud (🔊 on worker screens, Dec 2026) uses the phone's own text-to-speech
on the phone: nothing is sent anywhere for it.

## Google Play: Data safety

- Data is **encrypted in transit:** Yes (HTTPS only).
- Users can **request deletion:** Yes (in the app: More → Delete my account; link above).
- **Shared with third parties:** No (Supabase, Vercel, Expo, Sentry, Google Drive (the farm's own, for full-size photo, video and voice-note copies when the farm turns it on), Google Firebase (texts workers' sign-in codes to the number the farm saved for them) and Anthropic, which describes farm photos for the weekly farm health report, reads photos and record totals for the monthly farm review, names the crop in work photos so they can be searched, reads Owners' and Managers' harvest photos (scale weight and crop), writes the Hindi name and description of crops Owners and Managers add and the Hindi names of the farm's fields, turns what they say or type about the day's work into the work form (with work types, fields and workers' names), and writes the title and lines of a shareable harvest report from a period's harvest totals (and picks the best of its harvest photos when asked) when a farm turns these on, are service providers, which Play does not count as sharing).
- Collected: Personal info (name, email, user IDs, phone number), Photos, Videos,
  Audio (voice or sound recordings: voice notes on entries, optional),
  Location (precise, optional), App activity (other user-generated content),
  Device or other IDs (push notification address, optional),
  App info and performance (crash logs, if on), App activity (app
  interactions: screens opened and saves, for the farm Owner's App use card,
  **Analytics**). Everything else for **App functionality**,
  none optional except location, notifications and crash logs.
- **Closed test first:** a new personal Play developer account must run a
  closed test with **12 testers for 14 days** before it can publish to
  production. Start it as soon as the first Play build is uploaded.

## Google Play setup (once the developer account is approved)

About 30 minutes in Play Console, in this order. Answers for every form are
in the sections above.

1. **Create app:** name "Kovana Farm", default language English (India),
   App, Free. Accept the declarations.
2. **Release file:** GitHub → Actions → "Phone apps" → Run workflow → tick
   "Also build the Google Play file". About 15 minutes later the build's page
   on expo.dev (Expo account `gaganmani90`, project farm-activity-app) has a
   download for the `.aab`. Package name is `com.kotafarm.farmwork`; Play App
   Signing (the default) keeps the release key, and Expo keeps the upload key.
3. **Testing → Closed testing → Create track** ("Alpha" is fine). Testers:
   make an email list of at least **12 Gmail addresses** (farm staff, family,
   friends). Upload the `.aab` as the first release (release name e.g.
   "1.0.0 (1)", notes "First test"). Send the opt-in link to every tester;
   each must open it, tap "Become a tester" and install from Play.
4. **App content** (left menu → Policy → App content), answers above:
   privacy policy URL; ads: no; app access: "All or some functionality is
   restricted", with the review notes and the demo farm code; content rating
   questionnaire: category "Utility, productivity, communication or other",
   every question No; target audience: 18 and over; news app: no; COVID
   apps: no; data safety: the table above; government app: no; financial
   features: none; health: none.
5. **Store listing** (Grow → Store presence → Main store listing): short and
   full description from "Listing"; app icon `play-icon-512.png`; feature
   graphic `play-feature-graphic-1024x500.png`; phone screenshots
   `screenshot-*.png` (all in the project's Library under `launch/play/`;
   made from the app with sample data, no real names). Category Business,
   contact email gaganmani90@gmail.com, website https://kovana-farm-app.vercel.app.
6. **Wait 14 days** with at least 12 testers opted in the whole time, then
   Dashboard → "Apply for production". Google asks a few questions about the
   test; answer from what testers said.

Later releases: every change on main reaches installed apps over the air
(both channels), so a new `.aab` is needed only when native parts change
(the "Phone apps" run says so).

### Automatic internal testing (Dec 2026)

After the first release has been uploaded by hand (Google refuses API
uploads before that), a native change on main builds a new `.aab` (within
the month's build limit, `worker-app/AGENTS.md` → Build limit) and sends it to Play's **Internal testing** track, rolled out at once
(`submit.production.android` in `worker-app/eas.json`: track `internal`,
release status `completed`; the `play` job in `expo.yml` with
`--auto-submit`). Internal testers get it from Play in minutes, with no
Google review. Moving a build on to Closed testing or Production stays a
click in Play Console ("Promote release"). Set up once:

1. Google Cloud console (https://console.cloud.google.com), signed in as the
   Play account owner: pick or create a project → IAM & Admin → Service
   accounts → Create service account (name `expo-play-submit`, no roles) →
   open it → Keys → Add key → Create new key → JSON. A `.json` file
   downloads. Never commit it (this repo is public).
2. In the same project: APIs & Services → Library → **Google Play Android
   Developer API** → Enable.
3. Play Console → Users and permissions → Invite new users → the service
   account's email (`…@….iam.gserviceaccount.com`) → App permissions → add
   Kovana Farm → tick **Releases** (release to testing tracks, manage
   testing tracks) → Invite user.
4. expo.dev → project farm-activity-app → Credentials → Android →
   `com.kotafarm.farmwork` → Service credentials → "Google service account
   key for Expo Submit" → Add → upload the `.json`. Then delete the file
   from the computer.
Done Dec 11 2026. Off since Dec 24 2026 (no Android users yet): set the repo
variable `ANDROID_BUILDS` = `on` to start it again. While it is on: native change on
main (or "Phone apps" → Run workflow → "Also build the Google Play file") →
build on Expo → upload to Internal testing. To stop it, add the repo
variable `PLAY_AUTO` = `off` (GitHub → Settings → Secrets and variables →
Actions → Variables); the play job then only builds the `.aab`.

## Apple: unlisted distribution (Gagan chose Dec 4 2026)

**Review history.** 1.0 (8), submitted Dec 6 2026, came back Dec 7 as
"Guideline 2.1 - Information Needed": Apple wants a screen recording on a
physical iPhone (launch, sign-in, typical flow, account deletion) plus
answers on purpose and audience, setup and demo sign-in, external services,
regions, regulation and In-App Purchase, both in the App Review reply and in
the review Notes. The Notes in `worker-app/store.config.json` carry those
answers (the "App Store listing" workflow pushes them); keep them current
when the app gains a service or a sign-in path.

The iPhone app goes out **unlisted**: it passes the normal App Review, but it
is never in App Store search, charts or categories. Only people with the
direct link can install it. Apple's page:
https://developer.apple.com/support/unlisted-app-distribution . Apple declines
the request if the app hasn't been sent to App Review yet, or if it looks
like a beta. It applies to every later version too.

**Automated (Dec 6 2026):** GitHub Actions "App Store listing"
(`.github/workflows/app-store-listing.yml`) pushes the App Store text from
`worker-app/store.config.json` with EAS Metadata, using the App Store
Connect key stored on Expo: name, subtitle, description, keywords, support
and privacy URLs, categories, **manual release** and the App Review contact and notes (including the
unlisted line). It runs when either file changes on main, or by hand, and
never submits anything. Keep `store.config.json` and the Listing section
above in step. The App Review phone and the demo sign-in are private (this
repo is public): the job keeps whatever App Store Connect already has, and
skips the review section until a phone is entered there once. New iPhone
builds: "Phone apps" → Run workflow → "Also build for iPhone" (goes to
TestFlight).

What EAS Metadata can't do, so Gagan does it once in App Store Connect
(**nothing is sent to Apple for review without his OK**):

1. Version 1.0: upload the four iPhone 6.9" screenshots
   (`/mnt/project-files/launch/ios/`), and in App Review Information type
   the phone, the demo farm code (user name) and `123456` (password); then
   run "App Store listing" again so the notes go in.
2. App Privacy: the answers in "Apple: App Privacy" above, then Publish.
   Age Rating (App Information): "None" / "No" to everything (4+); eas-cli
   can't send Apple's newer questions yet.
3. Build: pick the newest TestFlight build.
4. Add for Review → Submit to App Review.
5. Right after, send the request form
   https://developer.apple.com/contact/request/unlisted-app/ (signed in as
   the account holder). Answers:
   - App name: Kovana Farm. Apple ID: the number under App Information.
   - Who it is for: the staff of Kovana Natural Farm, a natural farm in
     India (about 5–10 people now: workers, managers and the owner), and
     later other small farms that the owner sets up. It is not for the
     general public.
   - What it does: workers record daily farm work, harvests and photo
     updates (works offline); the owner and managers see labour, harvests,
     sales and photos.
   - How people get it: the farm owner sends the link to their own team;
     workers sign in with their farm's code and PIN, managers with a Google
     account the owner invited. There is no public sign-up, so the app is no
     use to anyone outside a farm.
6. When both are approved, Pricing and Availability shows "Unlisted App"
   with the link. Press **Release this version**, then send the link to the
   team (Android stays on the Play closed test).

Apple warns that anyone with the link can install an unlisted app. That's
fine here: without a farm code and PIN, or an invite, the app shows only
the sign-in screen.

## Review notes (paste into App Review / Play "App access")

The app needs a farm to sign in to. Reviewers must never see the real farm's
workers or records, so give them a separate demo farm:
(Since Dec 2026 "Sign in with PIN" opens Kovana's worker **names** with no
farm code, so a reviewer sees those first names, never their records; the
demo farm is reached by holding "Tap your name", as the notes say.)

1. Done automatically: GitHub Actions "Reviewer demo farm"
   (`.github/workflows/reviewer-farm.yml`, `scripts/reviewer-farm.ts`) keeps a
   separate "Demo Farm" on the live database with made-up entries, refreshed
   every Monday. Its farm code was given to Gagan privately (only its hash is
   in this public repo). Demo workers end in "(demo)" and use PIN 123456.
2. Paste:

   > Sign in as a farm worker: on the first screen tap "Sign in with PIN",
   > then press and hold the words "Tap your name" for a second to open the
   > farm code screen, enter farm code `<code>`, tap Connect, tap any name
   > ending in "(demo)", then enter PIN `123456`. Workers can add daily work, harvests and photo updates.
   >
   > Owner and manager accounts are Google accounts that a farm owner invites
   > by email; there is no public sign-up. Account deletion: More → Delete my
   > account (owners and managers). Worker accounts are created and removed by
   > the farm owner.

If the reviewer needs the owner screens, invite a Google account Apple gives
you (People → Invite) to the demo farm, as Viewer or Manager.

## Sign in with Apple (decision for Gagan)

Apple's rule 4.8 asks apps that offer Google sign-in to also offer Sign in
with Apple, unless the app is a business app where people sign in with an
account an organisation set up for them. Our case: there is no public sign-up,
a farm owner invites each Google address, and workers use a farm code and PIN.
That usually passes as a business app. **Since Dec 2026 any Google account
can set up its own farm in the app** ("Set up your farm"), which is a public
sign-up and makes the business-app argument weaker. **Gagan chose (Dec 4)
to turn new-farm signup off** until Sign in with Apple is added: the
production deploy sets `FARM_SIGNUP=off` on the API (`deploy.yml`, repo
variable `FARM_SIGNUP=on` reopens it), and a Google account in no farm
then sees only "ask your farm's Owner to invite you", no farm form
(`GET /v1/farms/signup`).
If review rejects it under 4.8, the fix
is to add Sign in with Apple through Supabase (an Apple Services ID and key,
and `expo-apple-authentication`, which needs a new phone build).

## Things already done in the app for review

- Delete my account (More tab) removes the Google sign-in, profile and farm access (`DELETE /v1/auth/me`).
- Microphone (Dec 2026, voice notes): asked only when a worker taps "Speak a note"; the permission text says why (`expo-audio` and `expo-image-picker` in `app.json`). Camera, photos and location each say why they are asked too. App Store Connect → App Privacy needs "Audio Data" added before the next review.
- Photos are re-saved without GPS/EXIF before upload, and stored privately.
- iPhone only (`supportsTablet: false`), portrait.
- `ITSAppUsesNonExemptEncryption: false` (HTTPS only), so no export compliance form per build.
