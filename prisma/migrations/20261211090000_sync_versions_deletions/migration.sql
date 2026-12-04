-- Offline sync (GET /v1/records?since=) and edit conflicts (PATCH with
-- If-Match). Additive only: a version counter on the records phones edit,
-- an (farm_id, updated_at) index for "changed since", and a deletions log
-- so phones learn about deletes. The API sets every value; the defaults
-- only make the new columns valid for existing rows.

-- AlterTable
ALTER TABLE "activities" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "harvests" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "plantings" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "trees" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "deletions" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "record_id" BIGINT NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deletions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "deletions_farm_id_deleted_at_idx" ON "deletions"("farm_id", "deleted_at");

-- CreateIndex
CREATE INDEX "activities_farm_id_updated_at_idx" ON "activities"("farm_id", "updated_at");

-- CreateIndex
CREATE INDEX "customers_farm_id_updated_at_idx" ON "customers"("farm_id", "updated_at");

-- CreateIndex
CREATE INDEX "harvests_farm_id_updated_at_idx" ON "harvests"("farm_id", "updated_at");

-- CreateIndex
CREATE INDEX "plantings_farm_id_updated_at_idx" ON "plantings"("farm_id", "updated_at");

-- CreateIndex
CREATE INDEX "sales_farm_id_updated_at_idx" ON "sales"("farm_id", "updated_at");

-- CreateIndex
CREATE INDEX "trees_farm_id_updated_at_idx" ON "trees"("farm_id", "updated_at");

-- AddForeignKey
ALTER TABLE "deletions" ADD CONSTRAINT "deletions_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Locked like every table (no policies: only the API reaches it).
ALTER TABLE "deletions" ENABLE ROW LEVEL SECURITY;
