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
3. **Storage → New bucket**: name `farm-photos`, tick **Public bucket**.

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

The first run prints the **farm code** (for example `K7QX-M2PA`). Write it
down. It isn't shown again; `npm run worker:add -- --new-code` makes a new one.
Running it again for a name resets that worker's PIN.

## 4. Vercel project 1: the API (5 min)

1. Vercel → **Add New → Project** → import `KotaFarm/farm-manager-api`.
2. Leave **Root Directory** as `./`. Framework should show **NestJS**.
   `vercel.json` in the repo sets the rest.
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

4. **Deploy**, then open the address on your phone.

## 6. Try it

1. Enter the farm code from step 3.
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
- **Photos don't upload**: check the bucket is **public** and named
  `farm-photos`, and `SUPABASE_SERVICE_ROLE_KEY` is set. Work still saves
  without the photo.

Every later push to `main` redeploys both projects automatically.
