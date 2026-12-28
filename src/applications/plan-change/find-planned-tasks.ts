import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { ITaskRepository } from '@/applications/task/itask-repository';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import type { PlannedTask, TaskBaseline } from '@/domains/plan-change/plan-change-item';
import type { Task } from '@/domains/task/task';

/** 計画変更の対象になる今のタスク。planned は記録に、task は書き込みに使う */
export type TargetTask = Readonly<{ planned: PlannedTask; task: Task }>;

/**
 * 今のタスクを、工程順・タスクNo順に返す（キーはタスクID）。
 * 基準は、BAC の内訳がずれないように、EVM と同じ読み方の値（findSourceTasks）を使う
 */
export async function findPlannedTasks(
  bufferPlanRepository: IBufferPlanRepository,
  taskRepository: ITaskRepository,
  wbsId: number,
  ledger: BufferLedger
): Promise<Map<number, TargetTask>> {
  const [sourceTasks, tasks] = await Promise.all([
    bufferPlanRepository.findSourceTasks(wbsId),
    taskRepository.findActiveByWbsId(wbsId),
  ]);
  return toPlannedTasks(sourceTasks, tasks, ledger);
}

/** findPlannedTasks の、読み込んだタスクから組み立てる部分 */
export function toPlannedTasks(
  sourceTasks: ReadonlyArray<BufferSourceTask>,
  tasks: ReadonlyArray<Task>,
  ledger: BufferLedger
): Map<number, TargetTask> {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  return new Map(
    sourceTasks.flatMap((source): [number, TargetTask][] => {
      const task = tasksById.get(source.taskId);
      const baseline = resolveBaseline(source);
      if (!task || !baseline) return [];
      const { taskId, taskNo, name } = source;
      const planned = {
        taskId,
        taskNo,
        name,
        baseline,
        isStarted: task.isStarted(),
        isDrawnDown: ledger.isDrawnTask(taskId),
      };
      return [[taskId, { planned, task }]];
    })
  );
}

/** 基準。未設定なら予定で代用する（確定の直前に作られたタスクなど、補われなかった場合に限る） */
function resolveBaseline({ baseline, plan }: BufferSourceTask): TaskBaseline | null {
  const schedule = baseline ?? plan;
  if (schedule === null) return null;
  return { ...schedule, manHours: baseline?.manHours ?? plan?.manHours ?? 0 };
}
