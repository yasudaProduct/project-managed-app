-- 確定後のバッファの操作（docs/specs/15-buffer.md 7章・15章、docs/plans/buffer-implementation-roadmap.md 段階6）
-- 明細に出どころ・状態・現在の発生確率を、台帳に種類ごとの項目（対象の明細、タスク、理由の区分など）を追加する

-- CreateEnum
CREATE TYPE "BufferItemOrigin" AS ENUM ('INITIAL', 'ADDITION');

-- CreateEnum
CREATE TYPE "BufferRiskStatus" AS ENUM ('OPEN', 'OCCURRED', 'CLOSED');

-- CreateEnum
CREATE TYPE "BufferDrawdownCause" AS ENUM ('RISK_OCCURRENCE', 'OMISSION');

-- CreateEnum
CREATE TYPE "BufferDrawnTaskHandling" AS ENUM ('DELETE', 'RECLASSIFY');

-- CreateEnum
CREATE TYPE "BufferReleaseDestination" AS ENUM ('PROFIT_FORECAST');

-- AlterTable
ALTER TABLE "buffer_item" ADD COLUMN     "currentProbabilityLevel" "BufferProbabilityLevel",
ADD COLUMN     "currentProbabilityPct" INTEGER,
ADD COLUMN     "origin" "BufferItemOrigin" NOT NULL DEFAULT 'INITIAL',
ADD COLUMN     "riskStatus" "BufferRiskStatus",
ADD COLUMN     "scopeChangeId" INTEGER;

-- AlterTable
ALTER TABLE "buffer_ledger_entry" ADD COLUMN     "approvedOn" DATE,
ADD COLUMN     "approver" TEXT,
ADD COLUMN     "canceledEntryId" INTEGER,
ADD COLUMN     "drawdownCause" "BufferDrawdownCause",
ADD COLUMN     "itemId" INTEGER,
ADD COLUMN     "releaseDestination" "BufferReleaseDestination",
ADD COLUMN     "taskHandling" "BufferDrawnTaskHandling",
ADD COLUMN     "taskId" INTEGER,
ADD COLUMN     "taskName" TEXT,
ADD COLUMN     "taskNo" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "buffer_ledger_entry_canceledEntryId_key" ON "buffer_ledger_entry"("canceledEntryId");

-- AddForeignKey
ALTER TABLE "buffer_item" ADD CONSTRAINT "buffer_item_scopeChangeId_fkey" FOREIGN KEY ("scopeChangeId") REFERENCES "plan_change"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_ledger_entry" ADD CONSTRAINT "buffer_ledger_entry_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "buffer_item"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_ledger_entry" ADD CONSTRAINT "buffer_ledger_entry_canceledEntryId_fkey" FOREIGN KEY ("canceledEntryId") REFERENCES "buffer_ledger_entry"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- 登録済みのリスクの明細は、「未発生」で、現在の発生確率は登録時と同じとして引き継ぐ
UPDATE "buffer_item"
SET "riskStatus" = 'OPEN',
    "currentProbabilityLevel" = "probabilityLevel",
    "currentProbabilityPct" = "probabilityPct"
WHERE "type" = 'RISK';
