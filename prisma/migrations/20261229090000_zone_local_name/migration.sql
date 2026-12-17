-- Hindi name of each zone (field), so workers can read "Where?" (Dec 2026).
ALTER TABLE "zones" ADD COLUMN "local_name" TEXT;
