-- Workers can sign in with Google as well as their PIN.
-- email: the Gmail an owner typed for this worker (lower case).
-- auth_user_id: the Supabase user who signed in with it, set on first use.
ALTER TABLE "workers" ADD COLUMN "email" TEXT;
ALTER TABLE "workers" ADD COLUMN "auth_user_id" UUID;

CREATE UNIQUE INDEX "workers_farm_id_email_key" ON "workers"("farm_id", "email");
CREATE UNIQUE INDEX "workers_farm_id_auth_user_id_key" ON "workers"("farm_id", "auth_user_id");
CREATE INDEX "workers_email_idx" ON "workers"("email");
CREATE INDEX "workers_auth_user_id_idx" ON "workers"("auth_user_id");
