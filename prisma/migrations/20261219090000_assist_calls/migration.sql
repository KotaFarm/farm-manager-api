-- "Tell the app" and scale-photo requests answered by Claude (spend cap and daily limit; no text or photo kept).
-- CreateTable
CREATE TABLE "assist_calls" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "cost_usd" DECIMAL(10,5) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assist_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assist_calls_created_at_idx" ON "assist_calls"("created_at");

-- CreateIndex
CREATE INDEX "assist_calls_farm_id_created_at_idx" ON "assist_calls"("farm_id", "created_at");

-- CreateIndex
CREATE INDEX "assist_calls_user_id_created_at_idx" ON "assist_calls"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "assist_calls" ADD CONSTRAINT "assist_calls_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assist_calls" ADD CONSTRAINT "assist_calls_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Deny by default for the anon / authenticated roles (no policies).
ALTER TABLE "assist_calls" ENABLE ROW LEVEL SECURITY;
