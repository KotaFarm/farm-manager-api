/*
  Warnings:

  - You are about to drop the column `crop` on the `harvests` table. All the data in the column will be lost.
  - You are about to drop the column `photo_url` on the `harvests` table. All the data in the column will be lost.
  - The `quality` column on the `harvests` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Added the required column `crop_id` to the `harvests` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "CropCategory" AS ENUM ('VEGETABLE', 'FRUIT', 'GRAIN', 'LEGUME', 'HERB', 'SPICE', 'OTHER');

-- CreateEnum
CREATE TYPE "HarvestQuality" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "PhotoSource" AS ENUM ('SUPABASE', 'GOOGLE_DRIVE', 'EXTERNAL');

-- AlterTable
ALTER TABLE "crops" ADD COLUMN     "category" "CropCategory" NOT NULL DEFAULT 'OTHER';

-- AlterTable
ALTER TABLE "harvests" DROP COLUMN "crop",
DROP COLUMN "photo_url",
ADD COLUMN     "crop_id" BIGINT NOT NULL,
ADD COLUMN     "unit_count" INTEGER,
ADD COLUMN     "unit_label" TEXT,
DROP COLUMN "quality",
ADD COLUMN     "quality" "HarvestQuality";

-- CreateTable
CREATE TABLE "crop_aliases" (
    "id" BIGSERIAL NOT NULL,
    "crop_id" BIGINT NOT NULL,
    "alias" TEXT NOT NULL,

    CONSTRAINT "crop_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "harvest_photos" (
    "id" BIGSERIAL NOT NULL,
    "harvest_id" BIGINT NOT NULL,
    "url" TEXT NOT NULL,
    "source" "PhotoSource" NOT NULL DEFAULT 'EXTERNAL',
    "caption" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "harvest_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crop_aliases_crop_id_alias_key" ON "crop_aliases"("crop_id", "alias");

-- CreateIndex
CREATE INDEX "harvest_photos_harvest_id_idx" ON "harvest_photos"("harvest_id");

-- CreateIndex
CREATE INDEX "harvests_farm_id_crop_id_idx" ON "harvests"("farm_id", "crop_id");

-- AddForeignKey
ALTER TABLE "crop_aliases" ADD CONSTRAINT "crop_aliases_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvest_photos" ADD CONSTRAINT "harvest_photos_harvest_id_fkey" FOREIGN KEY ("harvest_id") REFERENCES "harvests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
