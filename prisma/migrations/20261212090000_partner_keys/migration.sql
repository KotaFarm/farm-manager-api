-- Partner keys for the public API (X-Api-Key): only the key's sha256 is stored.
-- CreateTable
CREATE TABLE "partner_keys" (
    "id" BIGSERIAL NOT NULL,
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "partner_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_keys_key_hash_key" ON "partner_keys"("key_hash");

-- CreateIndex
CREATE INDEX "partner_keys_farm_id_idx" ON "partner_keys"("farm_id");

-- AddForeignKey
ALTER TABLE "partner_keys" ADD CONSTRAINT "partner_keys_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Deny by default for the anon / authenticated roles (no policies).
ALTER TABLE "partner_keys" ENABLE ROW LEVEL SECURITY;
