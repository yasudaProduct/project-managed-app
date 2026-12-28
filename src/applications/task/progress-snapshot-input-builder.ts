import { DEFAULT_COST_PER_HOUR } from '@/domains/evm/evm-constants';
import { Task } from '@/domains/task/task';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { ManualSnapshotContext, TaskProgressSnapshotInput } from './itask-repository';

export { DEFAULT_COST_PER_HOUR };

/**
 * Task ドメインから進捗スナップショット入力（時点データ・自己完結）を構築する。
 * WBSのインポート・手動編集（ガント等）の両方の記録経路で共用する。
 * 実績日は呼び出し元が持つ情報（Excel実績 or 直近スナップショットからの引き継ぎ）を渡す。
 */
export function buildProgressSnapshotInput(args: {
  task: Task;
  costPerHour: number;
  actualStart: Date | null;
  actualEnd: Date | null;
}): TaskProgressSnapshotInput {
  const { task, costPerHour, actualStart, actualEnd } = args;
  const kijun = task.periods?.find((p) => p.type.type === 'KIJUN');
  const yotei = task.periods?.find((p) => p.type.type === 'YOTEI');
  const plannedManHours = (yotei ? sumNormalKosu(yotei) : sumNormalKosu(kijun)) ?? 0;
  // 基準（KIJUN）未設定タスク（画面からの作成等）は予定をベースラインとして扱う。
  // 基準0のスナップショットが残るとas-of再構築時のBACから漏れるため。
  // KIJUN期間はあるが工数の行がない場合も未設定とみなす（基準日付はKIJUN期間の値を使う）。
  // KIJUN期間が存在して工数0の場合は、明示的な基準0としてそのまま尊重する。
  const baseManHours = sumNormalKosu(kijun) ?? plannedManHours;

  return {
    taskId: task.id ?? null, // 新規はnull（create後にtaskNoで解決）
    taskNo: task.taskNo.getValue(),
    progressRate: task.progressRate ?? null,
    status: task.status.status,
    plannedManHours,
    baseManHours,
    costPerHour,
    plannedStart: yotei?.startDate ?? null,
    plannedEnd: yotei?.endDate ?? null,
    baseStart: kijun?.startDate ?? yotei?.startDate ?? null,
    baseEnd: kijun?.endDate ?? yotei?.endDate ?? null,
    actualStart,
    actualEnd,
    isRemoved: false,
    phaseId: task.phaseId ?? null,
  };
}

/**
 * 実績日を持たない変更（ガント・タスクの編集・計画変更・バッファ計画の確定後のインポート）を、
 * 進捗履歴に残すためのスナップショット。実績日は、直近のスナップショットの値（actuals）を引き継ぐ。
 */
export function buildManualSnapshot(args: {
  task: Task;
  assignees: ReadonlyArray<WbsAssignee>;
  actuals: { actualStart: Date | null; actualEnd: Date | null } | null;
  snapshotAt: Date;
}): ManualSnapshotContext {
  const { task, assignees, actuals, snapshotAt } = args;
  const assignee =
    task.assigneeId === undefined ? undefined : assignees.find((candidate) => candidate.id === task.assigneeId);
  return {
    wbsId: task.wbsId,
    input: buildProgressSnapshotInput({
      task,
      costPerHour: assignee?.getCostPerHour() ?? DEFAULT_COST_PER_HOUR,
      actualStart: actuals?.actualStart ?? null,
      actualEnd: actuals?.actualEnd ?? null,
    }),
    snapshotAt,
  };
}

/**
 * タスクの削除を進捗履歴に残すためのスナップショット（tombstone）。削除以降の EVM への寄与を0にする。
 * スナップショットはタスクへの外部キーを持たないため、タスクを削除した後も残る。
 */
export function buildTombstoneSnapshot(task: Task, snapshotAt: Date): ManualSnapshotContext {
  return {
    wbsId: task.wbsId,
    input: {
      taskId: task.id ?? null,
      taskNo: task.taskNo.getValue(),
      progressRate: null,
      status: 'NOT_STARTED',
      plannedManHours: 0,
      baseManHours: 0,
      costPerHour: 0,
      plannedStart: null,
      plannedEnd: null,
      baseStart: null,
      baseEnd: null,
      actualStart: null,
      actualEnd: null,
      isRemoved: true,
      phaseId: null,
    },
    snapshotAt,
  };
}

/** 通常工数の合計。未設定（期間または工数の行がない）なら null、明示的な 0h は 0 */
function sumNormalKosu(period?: {
  manHours: { kosu: number; type: { type: string } }[];
}): number | null {
  const normal = (period?.manHours ?? []).filter((m) => m.type.type === 'NORMAL');
  if (normal.length === 0) return null;
  return normal.reduce((sum, m) => sum + Number(m.kosu), 0);
}
