import type { BufferItem } from '@/domains/buffer/buffer-item';
import type { DrawnBuffer } from '@/domains/buffer/buffer-plan';
import type { TxClient } from '@/infrastructures/task/task-tx-writer';
import { toLedgerColumns, toMutableItemColumns } from './buffer-plan-mapper';

/**
 * 取り崩しの記録（と、発生したリスクの状態）を、トランザクション内で1件書き込む。
 * 画面からの取り崩しと、確定後のインポートで共用する。
 * @param taskId 同じトランザクションで作ったタスクのID
 */
export async function createDrawdownTx(
  tx: TxClient,
  planId: number,
  { entry, occurredRisk }: DrawnBuffer,
  taskId: number
): Promise<void> {
  if (occurredRisk) await saveMutableItemColumnsTx(tx, [occurredRisk]);
  await tx.bufferLedgerEntry.create({
    data: { planId, ...toLedgerColumns({ ...entry, task: { ...entry.task, taskId } }) },
  });
}

/** 確定後の操作で変わる列だけを、明細に書き込む */
export async function saveMutableItemColumnsTx(tx: TxClient, items: ReadonlyArray<BufferItem>): Promise<void> {
  for (const item of items) {
    await tx.bufferItem.update({ where: { id: item.id }, data: toMutableItemColumns(item) });
  }
}
