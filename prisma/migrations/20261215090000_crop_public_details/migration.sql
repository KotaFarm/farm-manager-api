-- Public crop details for websites (kotaearth.com): a one-line description
-- and how many days a picking stays sellable (the availability window).
-- NULL = not set (availability then uses its default window).
ALTER TABLE "crops" ADD COLUMN "description" TEXT;
ALTER TABLE "crops" ADD COLUMN "shelf_life_days" INTEGER;

-- The owner's manual stock for the website (NULL = worked out automatically).
CREATE TYPE "StockOverride" AS ENUM ('AVAILABLE', 'OUT_OF_STOCK');
ALTER TABLE "crops" ADD COLUMN "stock_override" "StockOverride";
