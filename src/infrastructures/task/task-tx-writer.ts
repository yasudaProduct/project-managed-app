import type { $Enums } from '@prisma/client';
import type { ManualSnapshotContext } from '@/applications/task/itask-repository';
import type { Period } from '@/domains/task/period';
import type { Task } from '@/domains/task/task';
import type prisma from '@/lib/prisma/prisma';

/**
 * タスクをトランザクション内で書き込む共通処理。
 * タスクの書き込みを、別の集約の記録（計画変更など）と同じトランザクションに含めるために共用する。
 */

// $transaction コールバックが受け取る tx クライアントの型（拡張込みで推論）
export type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** タスクを期間・工数と一緒に作成し、採番されたIDを返す */
export async function createTaskTx(tx: TxClient, task: Task): Promise<number> {
  const { id } = await tx.wbsTask.create({
    data: {
      taskNo: task.taskNo?.getValue(),
      name: task.name,
      wbsId: task.wbsId,
      assigneeId: task.assigneeId ?? undefined,
      phaseId: task.phaseId ?? undefined,
      status: task.status.status,
      progressRate: task.progressRate,
    },
  });
  await createPeriodsTx(tx, id, task.wbsId, task.periods ?? []);
  return id;
}

/**
 * タスクの期間・工数を全入れ替えする。
 * 既存の期間を削除（工数は Cascade で連動削除）してから作り直し、重複して増えるのを防ぐ。
 */
export async function replacePeriodsTx(
  tx: TxClient,
  taskId: number,
  wbsId: number,
  periods: ReadonlyArray<Period>
): Promise<void> {
  await tx.taskPeriod.deleteMany({ where: { taskId } });
  await createPeriodsTx(tx, taskId, wbsId, periods);
}

/** 基準（KIJUN）の期間・工数だけを入れ替える。予定には触れない */
export async function replaceBaselinePeriodsTx(tx: TxClient, taskId: number, task: Task): Promise<void> {
  await tx.taskPeriod.deleteMany({ where: { taskId, type: 'KIJUN' } });
  const baselinePeriods = (task.periods ?? []).filter((period) => period.type.type === 'KIJUN');
  await createPeriodsTx(tx, taskId, task.wbsId, baselinePeriods);
}

/** 手動編集の進捗スナップショット（syncLogId=null）を1件追記する */
export async function createManualSnapshotTx(
  tx: TxClient,
  snapshot: ManualSnapshotContext,
  taskId: number
): Promise<void> {
  const s = snapshot.input;
  await tx.taskProgressSnapshot.create({
    data: {
      taskId: s.taskId ?? taskId,
      wbsId: snapshot.wbsId,
      taskNo: s.taskNo,
      snapshotAt: snapshot.snapshotAt,
      progressRate: s.progressRate,
      status: s.status as $Enums.TaskStatus,
      plannedManHours: s.plannedManHours,
      baseManHours: s.baseManHours,
      costPerHour: s.costPerHour,
      plannedStart: s.plannedStart,
      plannedEnd: s.plannedEnd,
      baseStart: s.baseStart,
      baseEnd: s.baseEnd,
      actualStart: s.actualStart,
      actualEnd: s.actualEnd,
      isRemoved: s.isRemoved,
      phaseId: s.phaseId,
      syncLogId: null,
    },
  });
}

async function createPeriodsTx(
  tx: TxClient,
  taskId: number,
  wbsId: number,
  periods: ReadonlyArray<Period>
): Promise<void> {
  for (const period of periods) {
    const { id: periodId } = await tx.taskPeriod.create({
      data: { taskId, startDate: period.startDate, endDate: period.endDate, type: period.type.type },
    });
    for (const manHour of period.manHours) {
      await tx.taskKosu.create({
        data: { periodId, wbsId, kosu: Number(manHour.kosu), type: manHour.type.type },
      });
    }
  }
}
