-- Workers' phones for the weekly "your week" message (Gagan, Dec 2026).
-- Workers sign in with a PIN, so their phones can't go in push_devices (members only).
CREATE TABLE "worker_push_devices" (
    "id" BIGSERIAL NOT NULL,
    "worker_id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "cheered_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_push_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "worker_push_devices_token_key" ON "worker_push_devices"("token");
CREATE INDEX "worker_push_devices_worker_id_idx" ON "worker_push_devices"("worker_id");
CREATE INDEX "worker_push_devices_farm_id_idx" ON "worker_push_devices"("farm_id");

ALTER TABLE "worker_push_devices" ADD CONSTRAINT "worker_push_devices_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "worker_push_devices" ADD CONSTRAINT "worker_push_devices_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "worker_push_devices" ENABLE ROW LEVEL SECURITY;
