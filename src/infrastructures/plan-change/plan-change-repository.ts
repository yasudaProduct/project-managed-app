import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import type { Prisma } from '@prisma/client';
import type { IPlanChangeRepository, PlanChangeTaskWrites } from '@/applications/plan-change/iplan-change-repository';
import { PlanChange, type ScopeChangeApproval } from '@/domains/plan-change/plan-change';
import type { PlanChangeItem, TaskBaseline } from '@/domains/plan-change/plan-change-item';
import { lockConfirmedPlanTx } from '@/infrastructures/buffer/buffer-plan-lock';
import {
  createManualSnapshotTx,
  createTaskTx,
  replaceBaselinePeriodsTx,
  type TxClient,
} from '@/infrastructures/task/task-tx-writer';
import { createPlanChangeTx } from './plan-change-tx-writer';

type PlanChangeDb = Prisma.PlanChangeGetPayload<{ include: { items: true } }>;
type PlanChangeItemDb = PlanChangeDb['items'][number];

@injectable()
export class PlanChangeRepository implements IPlanChangeRepository {
  async findByWbsId(wbsId: number): Promise<PlanChange[]> {
    const rows = await prisma.planChange.findMany({
      where: { wbsId },
      include: { items: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'asc' },
    });
    return rows.map(toPlanChange);
  }

  async register(change: PlanChange, writes: PlanChangeTaskWrites, planVersion: number): Promise<boolean> {
    return prisma.$transaction(
      async (tx) => {
        if (!(await lockConfirmedPlanTx(tx, change.wbsId, planVersion))) return false;
        const createdIds = await this.applyTaskWrites(tx, change.wbsId, writes);
        await createPlanChangeTx(tx, change, createdIds);
        return true;
      },
      // タスクの件数分の書き込みがあるため、既定の5秒では足りないことがある（TaskRepository の差分適用と同じ値）
      { timeout: 30000, maxWait: 30000 }
    );
  }

  /** タスクの変更を反映し、追加したタスクの「タスクNo → ID」を返す */
  private async applyTaskWrites(
    tx: TxClient,
    wbsId: number,
    { creates, updates, removes }: PlanChangeTaskWrites
  ): Promise<Map<string, number>> {
    const createdIds = new Map<string, number>();
    for (const task of creates) {
      createdIds.set(task.taskNo.getValue(), await createTaskTx(tx, task));
    }
    for (const { task, snapshot } of updates) {
      const { id } = await tx.wbsTask.findFirstOrThrow({
        where: { id: task.id ?? -1, wbsId, isDeleted: false },
        select: { id: true },
      });
      await replaceBaselinePeriodsTx(tx, id, task);
      await createManualSnapshotTx(tx, snapshot, id);
    }
    for (const { taskId, tombstone } of removes) {
      await createManualSnapshotTx(tx, tombstone, taskId);
      await tx.wbsTask.delete({ where: { id: taskId, wbsId } });
    }
    return createdIds;
  }
}

function toPlanChange(row: PlanChangeDb): PlanChange {
  return PlanChange.createFromDb({
    id: row.id,
    wbsId: row.wbsId,
    confirmationEntryId: row.confirmationEntryId,
    changedOn: row.changedOn,
    category: row.category,
    approval: toApproval(row),
    description: row.description,
    source: row.source,
    registeredBy: row.registeredBy,
    items: row.items.map(toItem),
  });
}

function toApproval({ category, isPaid, approver, approvedOn }: PlanChangeDb): ScopeChangeApproval | null {
  if (category !== 'SCOPE_CHANGE') return null;
  if (isPaid === null || approver === null || approvedOn === null) {
    throw new Error('計画変更のデータが不正です（スコープ変更の承認の情報が空）');
  }
  return { isPaid, approver, approvedOn };
}

function toItem(row: PlanChangeItemDb): PlanChangeItem {
  return {
    type: row.type,
    taskId: row.taskId,
    taskNo: row.taskNo,
    taskName: row.taskName,
    before: toBaseline(row.beforeStart, row.beforeEnd, row.beforeManHours),
    after: toBaseline(row.afterStart, row.afterEnd, row.afterManHours),
    deltaHours: Number(row.deltaHours),
  };
}

function toBaseline(
  startDate: Date | null,
  endDate: Date | null,
  manHours: Prisma.Decimal | null
): TaskBaseline | null {
  if (startDate === null || endDate === null || manHours === null) return null;
  return { startDate, endDate, manHours: Number(manHours) };
}
