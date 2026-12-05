-- Farm review: Claude's all-time look at the farm (monthly), and which photo
-- notes were made for it (each purpose has its own monthly spend cap).
ALTER TABLE "photo_notes" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'weekly';

-- CreateTable
CREATE TABLE "farm_reviews" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "batch_id" TEXT,
    "report" JSONB,
    "photos" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "cost_usd" DECIMAL(10,5) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farm_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "farm_reviews_farm_id_created_at_idx" ON "farm_reviews"("farm_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "farm_reviews" ADD CONSTRAINT "farm_reviews_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Closed to Supabase's automatic web API like every other table.
ALTER TABLE "farm_reviews" ENABLE ROW LEVEL SECURITY;
