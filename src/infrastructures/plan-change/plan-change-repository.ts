import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import type { Prisma } from '@prisma/client';
import type { IPlanChangeRepository, PlanChangeTaskWrites } from '@/applications/plan-change/iplan-change-repository';
import { PlanChange, type ScopeChangeApproval } from '@/domains/plan-change/plan-change';
import type { PlanChangeItem, TaskBaseline } from '@/domains/plan-change/plan-change-item';
import {
  createManualSnapshotTx,
  createTaskTx,
  replaceBaselinePeriodsTx,
  type TxClient,
} from '@/infrastructures/task/task-tx-writer';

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
        if (!(await this.lockConfirmedPlan(tx, change.wbsId, planVersion))) return false;
        const createdIds = await this.applyTaskWrites(tx, change.wbsId, writes);
        await tx.planChange.create({
          data: {
            ...toColumns(change),
            items: { create: change.items.map((item) => toItemColumns(item, createdIds)) },
          },
        });
        return true;
      },
      // タスクの件数分の書き込みがあるため、既定の5秒では足りないことがある（TaskRepository の差分適用と同じ値）
      { timeout: 30000, maxWait: 30000 }
    );
  }

  /**
   * 計画が確定済みで、読み込んだときから変わっていないことを確かめて版を進める。
   * 計画の行をロックするので、確定の取り消しや別の計画変更と同時に行われても、どちらかだけが反映される。
   */
  private async lockConfirmedPlan(tx: TxClient, wbsId: number, version: number): Promise<boolean> {
    const { count } = await tx.bufferPlan.updateMany({
      where: { wbsId, status: 'CONFIRMED', version },
      data: { version: { increment: 1 } },
    });
    return count === 1;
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

function toColumns(change: PlanChange) {
  return {
    wbsId: change.wbsId,
    confirmationEntryId: change.confirmationEntryId,
    changedOn: change.changedOn,
    category: change.category,
    isPaid: change.approval?.isPaid ?? null,
    approver: change.approval?.approver ?? null,
    approvedOn: change.approval?.approvedOn ?? null,
    description: change.description,
    source: change.source,
    registeredBy: change.registeredBy,
  } satisfies Omit<Prisma.PlanChangeUncheckedCreateInput, 'items'>;
}

/** 追加したタスクのIDは、作成した結果からタスクNoで引き当てる */
function toItemColumns(item: PlanChangeItem, createdIds: ReadonlyMap<string, number>) {
  const taskId = item.taskId ?? createdIds.get(item.taskNo);
  if (taskId === undefined) throw new Error(`計画変更の明細に対応するタスクがありません（${item.taskNo}）`);
  return {
    type: item.type,
    taskId,
    taskNo: item.taskNo,
    taskName: item.taskName,
    beforeStart: item.before?.startDate ?? null,
    beforeEnd: item.before?.endDate ?? null,
    beforeManHours: item.before?.manHours ?? null,
    afterStart: item.after?.startDate ?? null,
    afterEnd: item.after?.endDate ?? null,
    afterManHours: item.after?.manHours ?? null,
    deltaHours: item.deltaHours,
  } satisfies Omit<Prisma.PlanChangeItemUncheckedCreateInput, 'planChangeId'>;
}
