import type { TxClient } from '@/infrastructures/task/task-tx-writer';

/**
 * バッファ計画が確定済みで、読み込んだときから変わっていないことを確かめて版を進める。
 * 計画の行をロックするので、確定の取り消し・バッファの操作・計画変更が同時に行われても、どれか1つだけが反映される。
 */
export async function lockConfirmedPlanTx(tx: TxClient, wbsId: number, version: number): Promise<boolean> {
  const { count } = await tx.bufferPlan.updateMany({
    where: { wbsId, status: 'CONFIRMED', version },
    data: { version: { increment: 1 } },
  });
  return count === 1;
}
