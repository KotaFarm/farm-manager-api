-- Expense notifications (Gagan, Dec 2026: "notification as soon as an
-- update made in expense"): a per-phone switch like harvests / sales, on
-- for phones already registered.
ALTER TABLE "push_devices" ADD COLUMN "expenses" BOOLEAN NOT NULL DEFAULT true;
