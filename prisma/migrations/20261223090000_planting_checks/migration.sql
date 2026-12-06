-- Today's "still growing?" check: the farm day someone last said a planting is still growing.
ALTER TABLE "plantings" ADD COLUMN "growing_checked_on" DATE;
