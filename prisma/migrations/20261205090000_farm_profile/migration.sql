-- Farm profile (area, place, location) and who set a farm up in the app,
-- plus an optional area per field. All new columns are optional.
ALTER TABLE "farms" ADD COLUMN "area" DOUBLE PRECISION;
ALTER TABLE "farms" ADD COLUMN "area_unit" TEXT;
ALTER TABLE "farms" ADD COLUMN "place" TEXT;
ALTER TABLE "farms" ADD COLUMN "state" TEXT;
ALTER TABLE "farms" ADD COLUMN "country" TEXT;
ALTER TABLE "farms" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "farms" ADD COLUMN "longitude" DOUBLE PRECISION;
ALTER TABLE "farms" ADD COLUMN "created_by" UUID;

ALTER TABLE "zones" ADD COLUMN "area" DOUBLE PRECISION;

CREATE INDEX "farms_created_by_idx" ON "farms"("created_by");

ALTER TABLE "farms" ADD CONSTRAINT "farms_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
