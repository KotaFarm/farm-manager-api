-- Photo labels (Gagan, Dec 2026): the crop Claude saw in a work photo, a crop or place a person fixed, and the star.
-- CreateTable
CREATE TABLE "photo_labels" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "photo_id" BIGINT NOT NULL,
    "crop_id" BIGINT,
    "crop_by" TEXT,
    "zone_id" BIGINT,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "looked_at" TIMESTAMP(3),
    "cost_usd" DECIMAL(10,5) NOT NULL DEFAULT 0,
    "updated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "photo_labels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "photo_labels_crop_id_idx" ON "photo_labels"("crop_id");

-- CreateIndex
CREATE INDEX "photo_labels_zone_id_idx" ON "photo_labels"("zone_id");

-- CreateIndex
CREATE INDEX "photo_labels_updated_by_idx" ON "photo_labels"("updated_by");

-- CreateIndex
CREATE INDEX "photo_labels_looked_at_idx" ON "photo_labels"("looked_at");

-- CreateIndex
CREATE UNIQUE INDEX "photo_labels_farm_id_kind_photo_id_key" ON "photo_labels"("farm_id", "kind", "photo_id");

-- AddForeignKey
ALTER TABLE "photo_labels" ADD CONSTRAINT "photo_labels_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_labels" ADD CONSTRAINT "photo_labels_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_labels" ADD CONSTRAINT "photo_labels_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_labels" ADD CONSTRAINT "photo_labels_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "photo_labels" ENABLE ROW LEVEL SECURITY;
