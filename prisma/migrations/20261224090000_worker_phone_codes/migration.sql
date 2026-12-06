-- Sign-in codes by SMS for workers (Dec 2026): a mobile number per worker,
-- and one row per code asked for (for the send limits; Firebase sends and
-- checks the code, which is never stored).
ALTER TABLE "workers" ADD COLUMN "phone" TEXT;
CREATE UNIQUE INDEX "workers_farm_id_phone_key" ON "workers"("farm_id", "phone");

CREATE TABLE "login_codes" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "worker_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "login_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "login_codes_created_at_idx" ON "login_codes"("created_at");
CREATE INDEX "login_codes_farm_id_created_at_idx" ON "login_codes"("farm_id", "created_at");
CREATE INDEX "login_codes_worker_id_created_at_idx" ON "login_codes"("worker_id", "created_at");
ALTER TABLE "login_codes" ADD CONSTRAINT "login_codes_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "login_codes" ADD CONSTRAINT "login_codes_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "login_codes" ENABLE ROW LEVEL SECURITY;
