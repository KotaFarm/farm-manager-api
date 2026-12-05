-- Weekly farm health report: what Claude saw in each photo, and one report per farm per week.
CREATE TABLE "photo_notes" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "photo_id" BIGINT NOT NULL,
    "url" TEXT NOT NULL,
    "photo_date" DATE NOT NULL,
    "week_start" DATE NOT NULL,
    "group_key" TEXT NOT NULL,
    "group_label" TEXT NOT NULL,
    "context" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "batch_id" TEXT,
    "note" JSONB,
    "cost_usd" DECIMAL(10,5) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "photo_notes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "farm_health_reports" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "week_start" DATE NOT NULL,
    "report" JSONB NOT NULL,
    "photos" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "cost_usd" DECIMAL(10,5) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "farm_health_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "photo_notes_farm_id_kind_photo_id_key" ON "photo_notes"("farm_id", "kind", "photo_id");
CREATE INDEX "photo_notes_farm_id_week_start_idx" ON "photo_notes"("farm_id", "week_start");
CREATE INDEX "photo_notes_status_idx" ON "photo_notes"("status");
CREATE UNIQUE INDEX "farm_health_reports_farm_id_week_start_key" ON "farm_health_reports"("farm_id", "week_start");

ALTER TABLE "photo_notes" ADD CONSTRAINT "photo_notes_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "farm_health_reports" ADD CONSTRAINT "farm_health_reports_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "photo_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "farm_health_reports" ENABLE ROW LEVEL SECURITY;
