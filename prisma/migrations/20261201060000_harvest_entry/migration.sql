-- AlterTable
ALTER TABLE "crops" ADD COLUMN     "local_name" TEXT;

-- AlterTable
ALTER TABLE "harvests" ADD COLUMN     "client_id" TEXT,
ADD COLUMN     "worker_id" UUID;

-- CreateIndex
CREATE INDEX "harvests_worker_id_idx" ON "harvests"("worker_id");

-- CreateIndex
CREATE UNIQUE INDEX "harvests_farm_id_client_id_key" ON "harvests"("farm_id", "client_id");

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "workers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

