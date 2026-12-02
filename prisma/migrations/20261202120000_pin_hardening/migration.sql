-- Stronger worker PINs.
-- pin_lockouts: locks in a row since the last good login; each lock lasts
--   longer (15 min, 30, 1 h … up to a day). Reset by a good login or a new PIN.
-- pin_digits: length of the current PIN, learned when it is set or used, so
--   owners can see who still has an old 4- or 5-digit PIN. NULL = not known yet.
ALTER TABLE "workers" ADD COLUMN "pin_lockouts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "workers" ADD COLUMN "pin_digits" SMALLINT;
