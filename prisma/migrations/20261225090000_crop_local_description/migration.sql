-- Hindi copy of a crop's description (filled in automatically when the crop is added or its description changes; the owner can change it).
ALTER TABLE "crops" ADD COLUMN "local_description" TEXT;
