-- Row level security on every table, with no policies: deny by default.
--
-- `close_data_api` already took every right on these tables away from
-- Supabase's public roles (`anon`, `authenticated`), so the app's publishable
-- key can't read or change data. This is the second lock: if a grant ever
-- comes back (a dashboard click, a Supabase default), those roles still see
-- no rows, because no policy lets them.
--
-- Storage only, no business rules (AGENTS.md rule 1): there are no policies.
-- The API and the import scripts connect as the tables' owner, which row
-- level security does not apply to (it is not FORCEd), so they are not
-- affected. New tables must enable it in their own migration; CI checks.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
