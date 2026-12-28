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
  await replacePeriodsOfTypeTx(tx, taskId, task, 'KIJUN');
}

/**
 * タスクを、渡された値で上書きする。論理削除されていれば復活させる。
 * 値がない担当者・進捗率は、古い値が残らないように空にする（undefined のままだと「変更しない」になる）
 */
export async function overwriteTaskTx(tx: TxClient, taskId: number, task: Task): Promise<void> {
  await tx.wbsTask.update({
    where: { id: taskId, wbsId: task.wbsId },
    data: {
      name: task.name,
      assigneeId: task.assigneeId ?? null,
      phaseId: task.phaseId ?? null,
      status: task.status.status,
      progressRate: task.progressRate ?? 0, // 未設定は0（@default(0)・create挙動に一致）
      isDeleted: false,
      deletedAt: null,
    },
  });
  await replacePeriodsTx(tx, taskId, task.wbsId, task.periods ?? []);
}

/** 名前・工程・担当者・予定だけを書き込む。基準・状態・進捗率には触れない */
export async function updateTaskPlanTx(tx: TxClient, taskId: number, task: Task): Promise<void> {
  await tx.wbsTask.update({
    where: { id: taskId, wbsId: task.wbsId, isDeleted: false },
    data: { name: task.name, assigneeId: task.assigneeId ?? null, phaseId: task.phaseId ?? null },
  });
  await replacePeriodsOfTypeTx(tx, taskId, task, 'YOTEI');
}

/**
 * 進捗スナップショットを1件追記する。
 * @param syncLogId インポートのログのID。画面での変更なら null
 */
export async function createSnapshotTx(
  tx: TxClient,
  snapshot: ManualSnapshotContext,
  taskId: number,
  syncLogId: number | null = null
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
      syncLogId,
    },
  });
}

async function replacePeriodsOfTypeTx(
  tx: TxClient,
  taskId: number,
  task: Task,
  type: 'KIJUN' | 'YOTEI'
): Promise<void> {
  await tx.taskPeriod.deleteMany({ where: { taskId, type } });
  const periods = (task.periods ?? []).filter((period) => period.type.type === type);
  await createPeriodsTx(tx, taskId, task.wbsId, periods);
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
