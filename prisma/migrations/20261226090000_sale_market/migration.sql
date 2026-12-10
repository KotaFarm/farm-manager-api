-- A sale made by taking produce out to a market (Gagan, Dec 2026), told apart from a walk-in sale at the farm.
ALTER TABLE "sales" ADD COLUMN "market" BOOLEAN NOT NULL DEFAULT false;
