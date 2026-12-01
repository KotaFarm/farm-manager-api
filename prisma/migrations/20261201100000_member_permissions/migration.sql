-- AlterTable
ALTER TABLE "farm_memberships" ADD COLUMN     "permissions" JSONB;

-- AlterTable
ALTER TABLE "user_invites" ADD COLUMN     "farm_id" UUID,
ADD COLUMN     "permissions" JSONB;

-- AlterTable
ALTER TABLE "workers" ADD COLUMN     "permissions" JSONB;

-- AddForeignKey
ALTER TABLE "user_invites" ADD CONSTRAINT "user_invites_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

