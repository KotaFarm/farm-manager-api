-- Soil and irrigation water test results (one row per sample of a lab report), read by the farm review.
-- CreateTable
CREATE TABLE "soil_tests" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'soil',
    "sample" TEXT NOT NULL,
    "zone_id" BIGINT,
    "tested_on" DATE,
    "lab" TEXT,
    "values" JSONB NOT NULL,
    "units" TEXT,
    "report" TEXT,
    "file_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "soil_tests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "soil_tests_farm_id_idx" ON "soil_tests"("farm_id");

-- CreateIndex
CREATE INDEX "soil_tests_zone_id_idx" ON "soil_tests"("zone_id");

-- AddForeignKey
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Closed to Supabase's automatic web API like every other table.
ALTER TABLE "soil_tests" ENABLE ROW LEVEL SECURITY;
