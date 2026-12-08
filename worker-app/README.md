# Farm Work — worker app

The phone app farm workers use to record what they did, where, with how many
people and for how long. Built with Expo (React Native + TypeScript), so one
codebase runs as an **Android app**, an **iPhone app** and a **website**.

It lives in the `worker-app/` folder of the `farm-manager-api` repo and talks
to that API (the repo root). Owners analyse the data there
(`/v1/reports/labour`, `/v1/activities/export.csv`).

## How workers use it

1. **Tap "Sign in with PIN"** — Kovana's workers need no farm code. (Another
   farm types its farm code once: press and hold "Tap your name". The owner
   sees the code on the Workers screen.)
2. **Tap your name, type your PIN** — no email or Google account needed.
3. **Add work** — tap what (Weeding, Irrigation…), where (Okra Field…),
   people × hours. Add more lines for other jobs. Photo and note optional.
4. **Save** — the entry is stored on the phone first and sent when there's
   signal. Retrying never creates duplicates (each entry has a `clientId`).

Time and GPS location are added automatically (if the worker allows location).

## Screens

| Route | File | What |
|-------|------|------|
| `/` | `src/app/index.tsx` | sends you to setup, login or home |
| `/setup` | `src/app/setup.tsx` | farm code (another farm; hold "Tap your name" on `/login`) |
| `/login` | `src/app/login.tsx` | pick your name + PIN |
| `/home` | `src/app/home.tsx` | Add work, waiting-to-send list, recent work |
| `/add-work` | `src/app/add-work.tsx` | the work form |
| `/workers` | `src/app/workers.tsx` | owner: farm code, add workers, reset PINs, turn off (Admin/Manager) |
| `/auth-callback` | `src/app/auth-callback.tsx` | where Google sign-in returns to |

**Owners** tap **Owner sign in with Google** on the setup screen (Supabase
Google login, `src/lib/supabase.ts` + `src/lib/owner.tsx`). Only Admins and
Managers get in; only Admins can replace the farm code.

Logic lives outside the screens, in `src/lib/`: `api.ts` (HTTP), `outbox.ts`
(offline queue + sync), `draft.ts` (form rules), `session.tsx` (who's logged
in), `useCatalog.ts` (zones + activity types, cached), `device.ts` (camera,
GPS, ids), `owner.tsx` + `supabase.ts` (owner Google sign-in), `useWorkers.ts`
(Workers screen data).

## Run it

```bash
cd worker-app
npm install
cp .env.example .env          # set EXPO_PUBLIC_API_URL
npx expo start                # press w for web, or scan the QR code with Expo Go
```

The API must allow the web app's address in its `CORS_ORIGIN`.

## Tests

```bash
npm run test:cov    # Jest + React Native Testing Library; fails below 100% coverage
npm run typecheck
npm run lint
```

Tests are in `test/` (`test/mocks/` has stand-ins for expo-router and the
session). CI (`.github/workflows/worker-app.yml` at the repo root) runs all
three whenever something in `worker-app/` changes.

## Ship it

**Android APK for a few workers** (no Play Store needed):

```bash
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview   # gives a download link
```

Run these inside `worker-app/`. Set the real API address in `eas.json` first. Send the link on WhatsApp;
workers allow "install unknown apps" once.

**iPhone (TestFlight)** needs the Apple Developer Program:
`npx eas-cli@latest build -p ios --profile production`, then
`npx eas-cli@latest submit -p ios`.

**Website** (for iPhone users without the app, or a shared farm tablet):
import this repo in Vercel as a second project with **Root Directory =
`worker-app`** — `vercel.json` there already builds it. Set
`EXPO_PUBLIC_API_URL` in that project's environment variables.

**Fixes without reinstalling**: once `expo-updates` is added, `eas update`
pushes JavaScript fixes straight to installed apps.
