import type { Prisma } from '@prisma/client';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import type { PlanChangeItem } from '@/domains/plan-change/plan-change-item';
import type { TxClient } from '@/infrastructures/task/task-tx-writer';

/**
 * 計画変更の記録を、トランザクション内で1件追記する。
 * 計画変更の登録と、取り崩しの取り消し（作ったタスクの付け替え）で共用する。
 * @param createdIds 同じトランザクションで追加したタスクの「タスクNo → ID」
 * @returns 記録のID
 */
export async function createPlanChangeTx(
  tx: TxClient,
  change: PlanChange,
  createdIds: ReadonlyMap<string, number> = new Map()
): Promise<number> {
  const { id } = await tx.planChange.create({
    data: {
      ...toColumns(change),
      items: { create: change.items.map((item) => toItemColumns(item, createdIds)) },
    },
    select: { id: true },
  });
  return id;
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
