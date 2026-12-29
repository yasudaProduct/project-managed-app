import { injectable } from 'inversify';
import prisma from '@/lib/prisma/prisma';
import type {
  ConfirmedWbsImportWrites,
  IConfirmedWbsImportRepository,
} from '@/applications/wbs-sync/iconfirmed-wbs-import-repository';
import type { BufferPlan } from '@/domains/buffer/buffer-plan';
import { createDrawdownTx } from '@/infrastructures/buffer/buffer-drawdown-tx-writer';
import { lockConfirmedPlanTx } from '@/infrastructures/buffer/buffer-plan-lock';
import { createPlanChangeTx } from '@/infrastructures/plan-change/plan-change-tx-writer';
import {
  createSnapshotTx,
  createTaskTx,
  overwriteTaskTx,
  updateTaskPlanTx,
  type TxClient,
} from '@/infrastructures/task/task-tx-writer';

type TaskWrites = Pick<ConfirmedWbsImportWrites, 'creates' | 'updates' | 'removes'>;

@injectable()
export class ConfirmedWbsImportRepository implements IConfirmedWbsImportRepository {
  async apply(plan: BufferPlan, writes: ConfirmedWbsImportWrites): Promise<boolean> {
    const { id: planId, wbsId, version } = plan;
    if (planId === undefined) throw new Error('対象のバッファ計画にIDがありません');
    return prisma.$transaction(
      async (tx) => {
        if (!(await lockConfirmedPlanTx(tx, wbsId, version))) return false;
        const { id: syncLogId } = await tx.syncLog.create({ data: writes.syncLog, select: { id: true } });
        const createdIds = await this.applyTaskWrites(tx, wbsId, writes, syncLogId);
        if (writes.planChange) await createPlanChangeTx(tx, writes.planChange, createdIds);
        for (const drawn of writes.drawdowns) {
          const taskId = createdIds.get(drawn.entry.task.taskNo);
          if (taskId === undefined) throw new Error(`取り崩しで作るタスクがありません（${drawn.entry.task.taskNo}）`);
          await createDrawdownTx(tx, planId, drawn, taskId);
        }
        return true;
      },
      // タスクの件数分の書き込みがあるため、既定の5秒では足りないことがある（TaskRepository の差分適用と同じ値）
      { timeout: 30000, maxWait: 30000 }
    );
  }

  /** タスクの変更を反映し、追加・復活したタスクの「タスクNo → ID」を返す */
  private async applyTaskWrites(
    tx: TxClient,
    wbsId: number,
    { creates, updates, removes }: TaskWrites,
    syncLogId: number
  ): Promise<Map<string, number>> {
    const createdIds = new Map<string, number>();
    for (const { task, snapshot } of creates) {
      const taskId = task.id ?? (await createTaskTx(tx, task));
      // 論理削除されたタスクを復活させる
      if (task.id !== undefined) await overwriteTaskTx(tx, task.id, task);
      createdIds.set(task.taskNo.getValue(), taskId);
      await createSnapshotTx(tx, snapshot, taskId, syncLogId);
    }
    for (const { task, snapshot } of updates) {
      if (task.id === undefined) throw new Error(`変更するタスクにIDがありません（${task.taskNo.getValue()}）`);
      await updateTaskPlanTx(tx, task.id, task);
      await createSnapshotTx(tx, snapshot, task.id, syncLogId);
    }
    for (const { taskId, tombstone } of removes) {
      // 作業実績とのつながりを保つため、確定前のインポートと同じく論理削除にする
      await tx.wbsTask.update({
        where: { id: taskId, wbsId, isDeleted: false },
        data: { isDeleted: true, deletedAt: tombstone.snapshotAt },
      });
      await createSnapshotTx(tx, tombstone, taskId, syncLogId);
    }
    return createdIds;
  }
}
