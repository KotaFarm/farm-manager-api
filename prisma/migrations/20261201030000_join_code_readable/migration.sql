-- Keep the readable farm code so owners can see it on the Workers screen.
-- Nullable: codes made before this stay hash-only until replaced.
ALTER TABLE "worker_join_codes" ADD COLUMN "code" TEXT;
