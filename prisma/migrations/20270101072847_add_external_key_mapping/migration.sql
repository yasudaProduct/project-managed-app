-- CreateEnum
CREATE TYPE "ExternalKeyKind" AS ENUM ('USER', 'PROJECT');

-- CreateTable
CREATE TABLE "external_key_mappings" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "kind" "ExternalKeyKind" NOT NULL,
    "externalKey" TEXT NOT NULL,
    "internalId" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "external_key_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "external_key_mappings_sourceId_kind_externalKey_key" ON "external_key_mappings"("sourceId", "kind", "externalKey");

-- AddForeignKey
ALTER TABLE "external_key_mappings" ADD CONSTRAINT "external_key_mappings_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "import_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;
