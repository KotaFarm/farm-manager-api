-- What was planted in a zone, one row per species with plain facts
-- (Miyawaki forest, Dec 2026).
-- CreateTable
CREATE TABLE "zone_plants" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "zone_id" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "local_name" TEXT,
    "english_name" TEXT,
    "scientific_name" TEXT,
    "count" INTEGER,
    "layer" TEXT,
    "height_m" DOUBLE PRECISION,
    "growth" TEXT,
    "uses" TEXT,
    "about" TEXT,
    "planted_on" DATE,
    "source" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zone_plants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "zone_plants_zone_id_name_key" ON "zone_plants"("zone_id", "name");

-- CreateIndex
CREATE INDEX "zone_plants_farm_id_zone_id_idx" ON "zone_plants"("farm_id", "zone_id");

-- AddForeignKey
ALTER TABLE "zone_plants" ADD CONSTRAINT "zone_plants_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zone_plants" ADD CONSTRAINT "zone_plants_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Locked like every table: only the API (table owner) reads it.
ALTER TABLE "zone_plants" ENABLE ROW LEVEL SECURITY;
