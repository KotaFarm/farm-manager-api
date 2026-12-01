-- CreateEnum
CREATE TYPE "PlantingMethod" AS ENUM ('TRANSPLANT', 'NURSERY', 'OWN_SEED', 'PURCHASED_SEED');

-- CreateEnum
CREATE TYPE "PlantingStatus" AS ENUM ('GROWING', 'FINISHED');

-- CreateEnum
CREATE TYPE "TreeHealth" AS ENUM ('HEALTHY', 'UNHEALTHY', 'DEAD');

-- CreateTable
CREATE TABLE "plantings" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "crop_id" BIGINT NOT NULL,
    "zone_id" BIGINT,
    "sow_date" DATE NOT NULL,
    "method" "PlantingMethod",
    "status" "PlantingStatus",
    "seed_kg" DECIMAL(10,3),
    "saplings" INTEGER,
    "notes" TEXT,
    "client_id" TEXT,
    "worker_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plantings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trees" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "tag" TEXT NOT NULL,
    "crop_id" BIGINT NOT NULL,
    "zone_id" BIGINT,
    "tagged_date" DATE,
    "health" "TreeHealth",
    "notes" TEXT,
    "client_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tree_checks" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "tree_id" BIGINT NOT NULL,
    "check_date" DATE NOT NULL,
    "notes" TEXT,
    "client_id" TEXT,
    "worker_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tree_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photos" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "source" "PhotoSource" NOT NULL DEFAULT 'SUPABASE',
    "caption" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "planting_id" BIGINT,
    "tree_check_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plantings_farm_id_sow_date_idx" ON "plantings"("farm_id", "sow_date" DESC);

-- CreateIndex
CREATE INDEX "plantings_crop_id_idx" ON "plantings"("crop_id");

-- CreateIndex
CREATE INDEX "plantings_zone_id_idx" ON "plantings"("zone_id");

-- CreateIndex
CREATE INDEX "plantings_worker_id_idx" ON "plantings"("worker_id");

-- CreateIndex
CREATE UNIQUE INDEX "plantings_farm_id_client_id_key" ON "plantings"("farm_id", "client_id");

-- CreateIndex
CREATE INDEX "trees_crop_id_idx" ON "trees"("crop_id");

-- CreateIndex
CREATE INDEX "trees_zone_id_idx" ON "trees"("zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "trees_farm_id_tag_key" ON "trees"("farm_id", "tag");

-- CreateIndex
CREATE UNIQUE INDEX "trees_farm_id_client_id_key" ON "trees"("farm_id", "client_id");

-- CreateIndex
CREATE INDEX "tree_checks_tree_id_check_date_idx" ON "tree_checks"("tree_id", "check_date" DESC);

-- CreateIndex
CREATE INDEX "tree_checks_worker_id_idx" ON "tree_checks"("worker_id");

-- CreateIndex
CREATE UNIQUE INDEX "tree_checks_farm_id_client_id_key" ON "tree_checks"("farm_id", "client_id");

-- CreateIndex
CREATE INDEX "photos_planting_id_idx" ON "photos"("planting_id");

-- CreateIndex
CREATE INDEX "photos_tree_check_id_idx" ON "photos"("tree_check_id");

-- AddForeignKey
ALTER TABLE "plantings" ADD CONSTRAINT "plantings_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantings" ADD CONSTRAINT "plantings_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantings" ADD CONSTRAINT "plantings_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantings" ADD CONSTRAINT "plantings_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantings" ADD CONSTRAINT "plantings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trees" ADD CONSTRAINT "trees_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trees" ADD CONSTRAINT "trees_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trees" ADD CONSTRAINT "trees_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tree_checks" ADD CONSTRAINT "tree_checks_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tree_checks" ADD CONSTRAINT "tree_checks_tree_id_fkey" FOREIGN KEY ("tree_id") REFERENCES "trees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tree_checks" ADD CONSTRAINT "tree_checks_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tree_checks" ADD CONSTRAINT "tree_checks_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_planting_id_fkey" FOREIGN KEY ("planting_id") REFERENCES "plantings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_tree_check_id_fkey" FOREIGN KEY ("tree_check_id") REFERENCES "tree_checks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

