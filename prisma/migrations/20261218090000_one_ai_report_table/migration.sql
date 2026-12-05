-- allow-destructive: farm_reviews had no rows; the monthly farm review now lives in farm_health_reports (kind 'monthly'), one table for Claude's reports. Approved by the owner, Dec 5 2026.
-- Weekly photo reports and the monthly farm review share one table.
ALTER TABLE "farm_health_reports" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'weekly';
ALTER TABLE "farm_health_reports" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'done';
ALTER TABLE "farm_health_reports" ADD COLUMN "batch_id" TEXT;
ALTER TABLE "farm_health_reports" ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "farm_health_reports" ALTER COLUMN "report" DROP NOT NULL;

-- One report per farm, kind and period.
DROP INDEX "farm_health_reports_farm_id_week_start_key";
CREATE UNIQUE INDEX "farm_health_reports_farm_id_kind_week_start_key" ON "farm_health_reports"("farm_id", "kind", "week_start");

-- Replaced by farm_health_reports (kind 'monthly'); it was empty.
DROP TABLE "farm_reviews";
