import type { BufferBaselineTask } from './buffer-plan';

/** 期間と工数。工数だけが未入力のこともある */
export type TaskSchedule = Readonly<{
  startDate: Date;
  endDate: Date;
  manHours: number | null;
}>;

/** バッファの計算の元になるタスク。基準（KIJUN）と予定（YOTEI）の有無を区別して持つ */
export type BufferSourceTask = Readonly<{
  taskId: number;
  taskNo: string;
  name: string;
  phaseId: number | null;
  costPerHour: number;
  baseline: TaskSchedule | null;
  plan: TaskSchedule | null;
}>;

/** 確定時に、基準が未設定のタスクへ書き込む基準 */
export type BaselineFill = Readonly<{
  taskId: number;
  taskNo: string;
  name: string;
  startDate: Date;
  endDate: Date;
  manHours: number;
}>;

export type ResolvedBaselines = Readonly<{
  /** 全タスクの基準工数（未設定なら予定で代用した値） */
  baselineTasks: ReadonlyArray<BufferBaselineTask>;
  /** 予定の値を基準として書き込むタスク */
  fills: ReadonlyArray<BaselineFill>;
  /** 基準も予定もなく、補えないタスク */
  unplannedTasks: ReadonlyArray<BufferSourceTask>;
}>;

/**
 * 基準が未設定のタスクを、予定の値で補う（docs/specs/15-buffer.md 6章）。
 * 未設定のまま確定すると、確定後に予定を変えたとき、記録なしで BAC が変わってしまうため。
 * 基準工数が明示的に 0h のタスクは、未設定とみなさない。
 */
export function resolveBaselines(tasks: ReadonlyArray<BufferSourceTask>): ResolvedBaselines {
  const fills = tasks.flatMap((task) => toFill(task) ?? []);
  const filledHours = new Map(fills.map((fill) => [fill.taskId, fill.manHours]));
  return {
    baselineTasks: tasks.map((task) => ({
      taskId: task.taskId,
      taskNo: task.taskNo,
      phaseId: task.phaseId,
      baseManHours: task.baseline?.manHours ?? filledHours.get(task.taskId) ?? 0,
      costPerHour: task.costPerHour,
    })),
    fills,
    unplannedTasks: tasks.filter((task) => task.baseline === null && task.plan === null),
  };
}

function toFill(task: BufferSourceTask): BaselineFill | null {
  // 基準の日程だけがあるタスクは、日程を残して工数だけを補う
  const schedule = task.baseline ?? task.plan;
  if (schedule === null || (task.baseline !== null && task.baseline.manHours !== null)) return null;
  return {
    taskId: task.taskId,
    taskNo: task.taskNo,
    name: task.name,
    startDate: schedule.startDate,
    endDate: schedule.endDate,
    manHours: task.plan?.manHours ?? 0,
  };
}
