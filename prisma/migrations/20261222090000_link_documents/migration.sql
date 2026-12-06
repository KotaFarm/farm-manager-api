-- Lab results and Claude's reports point at their file in farm_documents (one documents table).
ALTER TABLE "soil_tests" ADD COLUMN "document_id" BIGINT;
ALTER TABLE "farm_health_reports" ADD COLUMN "document_id" BIGINT;

-- CreateIndex
CREATE INDEX "soil_tests_document_id_idx" ON "soil_tests"("document_id");
CREATE INDEX "farm_health_reports_document_id_idx" ON "farm_health_reports"("document_id");

-- AddForeignKey
ALTER TABLE "soil_tests" ADD CONSTRAINT "soil_tests_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "farm_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "farm_health_reports" ADD CONSTRAINT "farm_health_reports_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "farm_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
