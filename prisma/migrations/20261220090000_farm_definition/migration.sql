-- Farm definition: a description per zone, the farm's infrastructure
-- (tubewells, tanks, drip lines, shade nets…) and its documents (Owners only).
-- AlterTable
ALTER TABLE "zones" ADD COLUMN     "description" TEXT;

-- CreateTable
CREATE TABLE "farm_assets" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone_id" BIGINT,
    "source_id" BIGINT,
    "details" TEXT,
    "working" BOOLEAN NOT NULL DEFAULT true,
    "installed_on" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farm_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "farm_documents" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "expires_on" DATE,
    "zone_id" BIGINT,
    "asset_id" BIGINT,
    "notes" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farm_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "farm_assets_zone_id_idx" ON "farm_assets"("zone_id");

-- CreateIndex
CREATE INDEX "farm_assets_source_id_idx" ON "farm_assets"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "farm_assets_farm_id_name_key" ON "farm_assets"("farm_id", "name");

-- CreateIndex
CREATE INDEX "farm_documents_farm_id_kind_idx" ON "farm_documents"("farm_id", "kind");

-- CreateIndex
CREATE INDEX "farm_documents_zone_id_idx" ON "farm_documents"("zone_id");

-- CreateIndex
CREATE INDEX "farm_documents_asset_id_idx" ON "farm_documents"("asset_id");

-- CreateIndex
CREATE INDEX "farm_documents_created_by_idx" ON "farm_documents"("created_by");

-- AddForeignKey
ALTER TABLE "farm_assets" ADD CONSTRAINT "farm_assets_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_assets" ADD CONSTRAINT "farm_assets_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_assets" ADD CONSTRAINT "farm_assets_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "farm_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_documents" ADD CONSTRAINT "farm_documents_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_documents" ADD CONSTRAINT "farm_documents_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_documents" ADD CONSTRAINT "farm_documents_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "farm_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "farm_documents" ADD CONSTRAINT "farm_documents_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "farm_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "farm_documents" ENABLE ROW LEVEL SECURITY;
