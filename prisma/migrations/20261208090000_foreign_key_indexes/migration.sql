-- An index on every foreign key Supabase's performance advisor flagged
-- (unindexed_foreign_keys): farm lookups, harvests by crop, and the
-- created_by / updated_by links that deleting a profile has to scan.

-- CreateIndex
CREATE INDEX "farm_memberships_farm_id_idx" ON "farm_memberships"("farm_id");

-- CreateIndex
CREATE INDEX "user_invites_farm_id_idx" ON "user_invites"("farm_id");

-- CreateIndex
CREATE INDEX "harvests_crop_id_idx" ON "harvests"("crop_id");

-- CreateIndex
CREATE INDEX "harvests_created_by_idx" ON "harvests"("created_by");

-- CreateIndex
CREATE INDEX "harvests_updated_by_idx" ON "harvests"("updated_by");

-- CreateIndex
CREATE INDEX "zones_crop_id_idx" ON "zones"("crop_id");

-- CreateIndex
CREATE INDEX "activities_created_by_idx" ON "activities"("created_by");

-- CreateIndex
CREATE INDEX "customers_created_by_idx" ON "customers"("created_by");

-- CreateIndex
CREATE INDEX "customers_updated_by_idx" ON "customers"("updated_by");

-- CreateIndex
CREATE INDEX "sales_created_by_idx" ON "sales"("created_by");

-- CreateIndex
CREATE INDEX "sales_updated_by_idx" ON "sales"("updated_by");

-- CreateIndex
CREATE INDEX "plantings_created_by_idx" ON "plantings"("created_by");

-- CreateIndex
CREATE INDEX "plantings_updated_by_idx" ON "plantings"("updated_by");

-- CreateIndex
CREATE INDEX "trees_created_by_idx" ON "trees"("created_by");

-- CreateIndex
CREATE INDEX "trees_updated_by_idx" ON "trees"("updated_by");

-- CreateIndex
CREATE INDEX "tree_checks_created_by_idx" ON "tree_checks"("created_by");

-- CreateIndex
CREATE INDEX "photos_farm_id_idx" ON "photos"("farm_id");

