-- Farm expenses (Gagan, Dec 2026): money spent, added by Owners and Managers
-- in the app or copied daily from the farm's expense Google Sheet. Bills are
-- rows of the shared photos table (expense_id).
-- AlterTable
ALTER TABLE "photos" ADD COLUMN     "expense_id" BIGINT;

-- CreateTable
CREATE TABLE "expenses" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "spent_on" DATE NOT NULL,
    "amount_inr" DECIMAL(12,2) NOT NULL,
    "category" TEXT NOT NULL,
    "notes" TEXT,
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "client_id" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_farm_id_spent_on_idx" ON "expenses"("farm_id", "spent_on" DESC);

-- CreateIndex
CREATE INDEX "expenses_created_by_idx" ON "expenses"("created_by");

-- CreateIndex
CREATE INDEX "expenses_updated_by_idx" ON "expenses"("updated_by");

-- CreateIndex
CREATE INDEX "expenses_farm_id_updated_at_idx" ON "expenses"("farm_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_farm_id_client_id_key" ON "expenses"("farm_id", "client_id");

-- CreateIndex
CREATE INDEX "photos_expense_id_idx" ON "photos"("expense_id");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Locked like every table: only the API (table owner) reads it.
ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
