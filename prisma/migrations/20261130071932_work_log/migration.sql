-- CreateTable
CREATE TABLE "zones" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "crop_id" BIGINT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_types" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "local_name" TEXT,
    "icon" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workers" (
    "id" UUID NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "failed_pin_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_join_codes" (
    "farm_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_join_codes_pkey" PRIMARY KEY ("farm_id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "activity_date" DATE NOT NULL,
    "description" TEXT,
    "client_id" TEXT,
    "worker_id" UUID,
    "created_by" UUID,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_lines" (
    "id" BIGSERIAL NOT NULL,
    "activity_id" BIGINT NOT NULL,
    "activity_type_id" BIGINT NOT NULL,
    "zone_id" BIGINT,
    "worker_count" INTEGER NOT NULL DEFAULT 1,
    "hours_each" DECIMAL(5,2) NOT NULL,
    "notes" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "activity_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_photos" (
    "id" BIGSERIAL NOT NULL,
    "activity_id" BIGINT NOT NULL,
    "url" TEXT NOT NULL,
    "source" "PhotoSource" NOT NULL DEFAULT 'EXTERNAL',
    "caption" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "zones_farm_id_name_key" ON "zones"("farm_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "activity_types_farm_id_name_key" ON "activity_types"("farm_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "workers_farm_id_name_key" ON "workers"("farm_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "worker_join_codes_code_hash_key" ON "worker_join_codes"("code_hash");

-- CreateIndex
CREATE INDEX "activities_farm_id_activity_date_idx" ON "activities"("farm_id", "activity_date" DESC);

-- CreateIndex
CREATE INDEX "activities_worker_id_idx" ON "activities"("worker_id");

-- CreateIndex
CREATE UNIQUE INDEX "activities_farm_id_client_id_key" ON "activities"("farm_id", "client_id");

-- CreateIndex
CREATE INDEX "activity_lines_activity_id_idx" ON "activity_lines"("activity_id");

-- CreateIndex
CREATE INDEX "activity_lines_activity_type_id_idx" ON "activity_lines"("activity_type_id");

-- CreateIndex
CREATE INDEX "activity_lines_zone_id_idx" ON "activity_lines"("zone_id");

-- CreateIndex
CREATE INDEX "activity_photos_activity_id_idx" ON "activity_photos"("activity_id");

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zones" ADD CONSTRAINT "zones_crop_id_fkey" FOREIGN KEY ("crop_id") REFERENCES "crops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_types" ADD CONSTRAINT "activity_types_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workers" ADD CONSTRAINT "workers_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_join_codes" ADD CONSTRAINT "worker_join_codes_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_lines" ADD CONSTRAINT "activity_lines_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_lines" ADD CONSTRAINT "activity_lines_activity_type_id_fkey" FOREIGN KEY ("activity_type_id") REFERENCES "activity_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_lines" ADD CONSTRAINT "activity_lines_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_photos" ADD CONSTRAINT "activity_photos_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
