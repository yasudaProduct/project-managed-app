-- AlterTable
ALTER TABLE "import_sources" ADD COLUMN "tokenHash" TEXT,
ADD COLUMN "tokenIssuedAt" TIMESTAMPTZ,
ADD COLUMN "tokenIssuedBy" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "import_sources_tokenHash_key" ON "import_sources"("tokenHash");
