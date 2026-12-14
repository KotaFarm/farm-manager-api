-- The date written on a farm document itself (report, gate pass, lab test); null = unknown.
ALTER TABLE "farm_documents" ADD COLUMN "dated_on" DATE;
