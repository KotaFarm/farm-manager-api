-- Work done by someone who isn't a registered worker (a temporary hire):
-- the name the owner typed when picking "Other" on Add work. NULL otherwise.
ALTER TABLE "activities" ADD COLUMN "other_worker" TEXT;
