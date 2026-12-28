-- バッファ計画（docs/specs/15-buffer.md 15章、docs/plans/buffer-implementation-roadmap.md 段階4）
-- 計画・明細・台帳・確定時のタスク一覧のテーブルと、発生確率の値（システム設定）・判定の境界（プロジェクト設定）を追加する

-- CreateEnum
CREATE TYPE "BufferPlanStatus" AS ENUM ('PLANNING', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "BufferItemType" AS ENUM ('RISK', 'RATIO');

-- CreateEnum
CREATE TYPE "BufferProbabilityLevel" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "BufferLedgerEntryType" AS ENUM ('CONFIRM', 'CONFIRM_CANCEL', 'ADDITION', 'DRAWDOWN', 'DRAWDOWN_CANCEL', 'RELEASE');

-- AlterTable
ALTER TABLE "project_settings" ADD COLUMN     "bufferCriticalMarginPt" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "bufferHealthyMarginPt" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "system_settings" ADD COLUMN     "bufferProbabilityHighPct" INTEGER NOT NULL DEFAULT 70,
ADD COLUMN     "bufferProbabilityLowPct" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "bufferProbabilityMediumPct" INTEGER NOT NULL DEFAULT 40;

-- CreateTable
CREATE TABLE "buffer_plan" (
    "id" SERIAL NOT NULL,
    "wbsId" INTEGER NOT NULL,
    "status" "BufferPlanStatus" NOT NULL DEFAULT 'PLANNING',
    "initialBacHours" DECIMAL(65,30),
    "initialBacAmount" DECIMAL(65,30),
    "hourlyRate" DECIMAL(65,30),
    "rateMethod" "EvmBufferCostMethod",
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "buffer_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buffer_item" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "type" "BufferItemType" NOT NULL,
    "title" TEXT NOT NULL,
    "releaseCondition" TEXT,
    "securedHours" DECIMAL(65,30),
    "riskDescription" TEXT,
    "impactHours" DECIMAL(65,30),
    "impactBreakdown" TEXT,
    "probabilityLevel" "BufferProbabilityLevel",
    "probabilityPct" INTEGER,
    "probabilityReason" TEXT,
    "phaseId" INTEGER,
    "ratioPct" DECIMAL(65,30),
    "ratioReason" TEXT,
    "targetHours" DECIMAL(65,30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "buffer_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buffer_ledger_entry" (
    "id" SERIAL NOT NULL,
    "planId" INTEGER NOT NULL,
    "type" "BufferLedgerEntryType" NOT NULL,
    "entryDate" DATE NOT NULL,
    "hours" DECIMAL(65,30) NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "reason" TEXT,
    "decidedBy" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buffer_ledger_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buffer_baseline_task" (
    "ledgerEntryId" INTEGER NOT NULL,
    "taskId" INTEGER NOT NULL,
    "taskNo" TEXT NOT NULL,
    "phaseId" INTEGER,
    "baseManHours" DECIMAL(65,30) NOT NULL,
    "costPerHour" DECIMAL(65,30) NOT NULL,

    CONSTRAINT "buffer_baseline_task_pkey" PRIMARY KEY ("ledgerEntryId","taskId")
);

-- CreateIndex
CREATE UNIQUE INDEX "buffer_plan_wbsId_key" ON "buffer_plan"("wbsId");

-- CreateIndex
CREATE INDEX "buffer_item_planId_idx" ON "buffer_item"("planId");

-- CreateIndex
CREATE INDEX "buffer_ledger_entry_planId_idx" ON "buffer_ledger_entry"("planId");

-- AddForeignKey
ALTER TABLE "buffer_plan" ADD CONSTRAINT "buffer_plan_wbsId_fkey" FOREIGN KEY ("wbsId") REFERENCES "wbs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_item" ADD CONSTRAINT "buffer_item_planId_fkey" FOREIGN KEY ("planId") REFERENCES "buffer_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_item" ADD CONSTRAINT "buffer_item_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "wbs_phase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_ledger_entry" ADD CONSTRAINT "buffer_ledger_entry_planId_fkey" FOREIGN KEY ("planId") REFERENCES "buffer_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buffer_baseline_task" ADD CONSTRAINT "buffer_baseline_task_ledgerEntryId_fkey" FOREIGN KEY ("ledgerEntryId") REFERENCES "buffer_ledger_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

