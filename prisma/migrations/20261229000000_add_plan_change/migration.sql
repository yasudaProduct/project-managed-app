-- 計画変更の記録（docs/specs/15-buffer.md 8章、docs/plans/buffer-implementation-roadmap.md 段階5）
-- バッファ計画の確定後に行った、タスクの追加・削除・基準の変更と理由を記録するテーブルを追加する

-- CreateEnum
CREATE TYPE "PlanChangeCategory" AS ENUM ('SCOPE_CHANGE', 'REPLAN', 'CORRECTION');

-- CreateEnum
CREATE TYPE "PlanChangeItemType" AS ENUM ('ADD', 'REMOVE', 'BASELINE_CHANGE');

-- CreateEnum
CREATE TYPE "PlanChangeSource" AS ENUM ('SCREEN', 'IMPORT');

-- CreateTable
CREATE TABLE "plan_change" (
    "id" SERIAL NOT NULL,
    "wbsId" INTEGER NOT NULL,
    "confirmationEntryId" INTEGER NOT NULL,
    "changedOn" DATE NOT NULL,
    "category" "PlanChangeCategory" NOT NULL,
    "isPaid" BOOLEAN,
    "approver" TEXT,
    "approvedOn" DATE,
    "description" TEXT NOT NULL,
    "source" "PlanChangeSource" NOT NULL,
    "registeredBy" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_change_item" (
    "id" SERIAL NOT NULL,
    "planChangeId" INTEGER NOT NULL,
    "type" "PlanChangeItemType" NOT NULL,
    "taskId" INTEGER NOT NULL,
    "taskNo" TEXT NOT NULL,
    "taskName" TEXT NOT NULL,
    "beforeStart" DATE,
    "beforeEnd" DATE,
    "beforeManHours" DECIMAL(65,30),
    "afterStart" DATE,
    "afterEnd" DATE,
    "afterManHours" DECIMAL(65,30),
    "deltaHours" DECIMAL(65,30) NOT NULL,

    CONSTRAINT "plan_change_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plan_change_wbsId_idx" ON "plan_change"("wbsId");

-- CreateIndex
CREATE INDEX "plan_change_confirmationEntryId_idx" ON "plan_change"("confirmationEntryId");

-- CreateIndex
CREATE INDEX "plan_change_item_planChangeId_idx" ON "plan_change_item"("planChangeId");

-- AddForeignKey
ALTER TABLE "plan_change" ADD CONSTRAINT "plan_change_wbsId_fkey" FOREIGN KEY ("wbsId") REFERENCES "wbs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_change" ADD CONSTRAINT "plan_change_confirmationEntryId_fkey" FOREIGN KEY ("confirmationEntryId") REFERENCES "buffer_ledger_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_change_item" ADD CONSTRAINT "plan_change_item_planChangeId_fkey" FOREIGN KEY ("planChangeId") REFERENCES "plan_change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

