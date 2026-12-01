-- Close Supabase's automatic web API (PostgREST / GraphQL) on our tables.
--
-- Supabase gives its public roles `anon` and `authenticated` full access to
-- every table in the public schema, and the app's publishable key (shipped in
-- the web app on purpose) acts as `anon`. With no row level security, that
-- key could read and change every farm's data directly, skipping the API.
-- Nothing in the app uses that route: all data goes through this API, which
-- connects as the table owner and is not affected by these revokes.
--
-- Only runs where those roles exist (Supabase), so local Postgres is fine.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      -- Tables added by later migrations stay closed too.
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END $$;
