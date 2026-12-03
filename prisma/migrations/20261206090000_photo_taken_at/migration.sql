-- When and where each photo was taken (from the photo itself or the phone),
-- so photos of one plant can be lined up over time. Null when unknown.
ALTER TABLE "activity_photos" ADD COLUMN "taken_at" TIMESTAMP(3),
ADD COLUMN "latitude" DECIMAL(9,6),
ADD COLUMN "longitude" DECIMAL(9,6);

ALTER TABLE "harvest_photos" ADD COLUMN "taken_at" TIMESTAMP(3),
ADD COLUMN "latitude" DECIMAL(9,6),
ADD COLUMN "longitude" DECIMAL(9,6);

ALTER TABLE "photos" ADD COLUMN "taken_at" TIMESTAMP(3),
ADD COLUMN "latitude" DECIMAL(9,6),
ADD COLUMN "longitude" DECIMAL(9,6);
