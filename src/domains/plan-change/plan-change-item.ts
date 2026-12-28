import { describeDrawnTaskProtection } from '@/domains/buffer/buffer-ledger';
import { removeFloatError } from '@/domains/buffer/buffer-rounding';
import type { PlanChangeItemType } from '@/types/plan-change';
import { PlanChangeRuleError } from './plan-change-rule-error';

/** タスクの基準（日程と工数） */
export type TaskBaseline = Readonly<{
  /** 日付のみ（UTC 0時） */
  startDate: Date;
  endDate: Date;
  manHours: number;
}>;

/** 計画変更の対象になる、今あるタスク */
export type PlannedTask = Readonly<{
  taskId: number;
  taskNo: string;
  name: string;
  baseline: TaskBaseline;
  /** 着手済みか（Task.isStarted） */
  isStarted: boolean;
  /** 取り消されていない取り崩しで作ったタスクか（BufferLedger.isDrawnTask） */
  isDrawnDown: boolean;
}>;

/**
 * 計画変更の明細（タスク1件分の変更）。
 * 削除したタスクの記録も読めるように、タスクは参照ではなく値（ID・タスクNo・名前）で持つ。
 */
export type PlanChangeItem = Readonly<{
  type: PlanChangeItemType;
  /** 追加するタスクは、保存するまで null */
  taskId: number | null;
  taskNo: string;
  taskName: string;
  /** 変更前の基準。追加なら null */
  before: TaskBaseline | null;
  /** 変更後の基準。削除なら null */
  after: TaskBaseline | null;
  /** 工数の増減（増加が正）。合計したときに BAC とずれないように、0.01h には丸めない */
  deltaHours: number;
}>;

/** タスクの追加。基準は必須 */
export function addTaskItem(args: { taskNo: string; taskName: string; baseline: TaskBaseline }): PlanChangeItem {
  const taskName = args.taskName.trim();
  if (taskName === '') throw new PlanChangeRuleError('追加するタスクの名前を入力してください');
  assertBaseline(args.taskNo, args.baseline);
  return {
    type: 'ADD',
    taskId: null,
    taskNo: args.taskNo,
    taskName,
    before: null,
    after: args.baseline,
    deltaHours: removeFloatError(args.baseline.manHours),
  };
}

/**
 * 取り崩しで作ったタスクを、計画変更で追加したものとして引き継ぐ（取り崩しの取り消しで、タスクを残すとき）。
 * タスクは今あるものをそのまま使うので、IDが決まっている
 */
export function reclassifyTaskItem(task: PlannedTask): PlanChangeItem {
  return {
    ...addTaskItem({ taskNo: task.taskNo, taskName: task.name, baseline: task.baseline }),
    taskId: task.taskId,
  };
}

/** タスクの削除。着手済みでも、理由を付ければ削除できる（実績は残り、超過として計上される） */
export function removeTaskItem(task: PlannedTask): PlanChangeItem {
  assertNotDrawnDown(task);
  return {
    type: 'REMOVE',
    taskId: task.taskId,
    taskNo: task.taskNo,
    taskName: task.name,
    before: task.baseline,
    after: null,
    deltaHours: removeFloatError(-task.baseline.manHours),
  };
}

/** 基準（工数・日程）の変更。未着手のタスクだけ */
export function changeBaselineItem(task: PlannedTask, after: TaskBaseline): PlanChangeItem {
  assertNotDrawnDown(task);
  if (task.isStarted) throw new PlanChangeRuleError(`着手済みのタスクの基準は変えられません（${task.taskNo}）`);
  assertBaseline(task.taskNo, after);
  if (isSameBaseline(task.baseline, after)) throw new PlanChangeRuleError(`基準が変わっていません（${task.taskNo}）`);
  return {
    type: 'BASELINE_CHANGE',
    taskId: task.taskId,
    taskNo: task.taskNo,
    taskName: task.name,
    before: task.baseline,
    after,
    deltaHours: removeFloatError(after.manHours - task.baseline.manHours),
  };
}

/** 取り崩しで作ったタスクの増減は、台帳に記録する。計画変更でも扱うと、BAC の内訳で二重に数えてしまう */
function assertNotDrawnDown({ isDrawnDown, taskNo }: PlannedTask): void {
  if (isDrawnDown) throw new PlanChangeRuleError(describeDrawnTaskProtection(taskNo));
}

function assertBaseline(taskNo: string, { startDate, endDate, manHours }: TaskBaseline): void {
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new PlanChangeRuleError(`基準の開始日と終了日を入力してください（${taskNo}）`);
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new PlanChangeRuleError(`基準の終了日は、開始日以降にしてください（${taskNo}）`);
  }
  if (!Number.isFinite(manHours) || manHours < 0) {
    throw new PlanChangeRuleError(`基準工数は0以上の数値で入力してください（${taskNo}）`);
  }
}

function isSameBaseline(a: TaskBaseline, b: TaskBaseline): boolean {
  return (
    a.startDate.getTime() === b.startDate.getTime() &&
    a.endDate.getTime() === b.endDate.getTime() &&
    a.manHours === b.manHours
  );
}
