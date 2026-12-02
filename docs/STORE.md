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
| Contact email | **To do (Gagan):** a farm address, not a personal one. Add it to the store pages and to the Contact section of `privacy.html`. |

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
  > worked, hours, kilograms harvested, the latest photos, sales, plantings and
  > tree checks. They add workers, reset PINs and choose what each person may
  > see.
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
| Phone number (customers' numbers an owner types in Sales) | Yes | Yes | App functionality |
| Photos | Yes | Yes | App functionality |
| Precise location (work entries, only while in use) | Yes | Yes | App functionality |
| Other user content (work, harvest and sales records, notes) | Yes | Yes | App functionality |
| User ID | Yes | Yes | App functionality |
| Crash data | Yes, if `EXPO_PUBLIC_SENTRY_DSN` is set | No | App functionality |

Not collected: contacts, health, financial info, browsing or search history,
purchases, advertising data, audio.

## Google Play: Data safety

- Data is **encrypted in transit:** Yes (HTTPS only).
- Users can **request deletion:** Yes (in the app: Team → Delete my account; link above).
- **Shared with third parties:** No (Supabase, Vercel, Expo, Sentry are service providers, which Play does not count as sharing).
- Collected: Personal info (name, email, user IDs, phone number), Photos,
  Location (precise, optional), App activity (other user-generated content),
  App info and performance (crash logs, if on). All for **App functionality**,
  none optional except location and crash logs.
- **Closed test first:** a new personal Play developer account must run a
  closed test with **12 testers for 14 days** before it can publish to
  production. Start it as soon as the first Play build is uploaded.

## Review notes (paste into App Review / Play "App access")

The app needs a farm to sign in to. Reviewers must never see the real farm's
workers or records, so give them a separate demo farm:

1. Done automatically: GitHub Actions "Reviewer demo farm"
   (`.github/workflows/reviewer-farm.yml`, `scripts/reviewer-farm.ts`) keeps a
   separate "Demo Farm" on the live database with made-up entries, refreshed
   every Monday. Its farm code was given to Gagan privately (only its hash is
   in this public repo). Demo workers end in "(demo)" and use PIN 123456.
2. Paste:

   > Sign in as a farm worker: on the first screen tap "Use farm code and PIN",
   > enter farm code `<code>`, tap any name ending in "(demo)", then enter PIN
   > `123456`. Workers can add daily work, harvests and photo updates.
   >
   > Owner and manager accounts are Google accounts that a farm owner invites
   > by email; there is no public sign-up. Account deletion: Team → Delete my
   > account (owners and managers). Worker accounts are created and removed by
   > the farm owner.

If the reviewer needs the owner screens, invite a Google account Apple gives
you (People → Invite) to the demo farm, as Viewer or Manager.

## Sign in with Apple (decision for Gagan)

Apple's rule 4.8 asks apps that offer Google sign-in to also offer Sign in
with Apple, unless the app is a business app where people sign in with an
account an organisation set up for them. Our case: there is no public sign-up,
a farm owner invites each Google address, and workers use a farm code and PIN.
That usually passes as a business app. If review rejects it under 4.8, the fix
is to add Sign in with Apple through Supabase (an Apple Services ID and key,
and `expo-apple-authentication`, which needs a new phone build).

## Things already done in the app for review

- Delete my account (Team tab) removes the Google sign-in, profile and farm access (`DELETE /v1/auth/me`).
- No microphone permission (`microphonePermission: false`); camera, photos and location each say why they are asked.
- Photos are re-saved without GPS/EXIF before upload, and stored privately.
- iPhone only (`supportsTablet: false`), portrait.
- `ITSAppUsesNonExemptEncryption: false` (HTTPS only), so no export compliance form per build.
