import type { Phase } from '@/domains/phase/phase';
import { findRenumberedTasks, isStandardTaskNo, type WbsImportDiff } from '@/domains/wbs-sync/wbs-import-diff';
import type { TaskDependency } from '@/domains/task-dependency/task-dependency';
import type { Task } from '@/domains/task/task';
import type { WbsImportDeletedTaskDto, WbsImportRenumberedTaskDto, WbsImportTaskDto } from '@/types/wbs-import';

/** インポートのプレビューに出す内容への変換。確定前と確定後で共用する */
export class WbsImportPreviewMapper {
  private readonly phaseNames: ReadonlyMap<number | undefined, string>;
  private readonly phaseCodes: string[];
  private readonly dependentTaskIds: ReadonlySet<number>;

  constructor(phases: ReadonlyArray<Phase>, dependencies: ReadonlyArray<TaskDependency>) {
    this.phaseNames = new Map(phases.map((phase) => [phase.id, phase.name]));
    this.phaseCodes = phases.map((phase) => phase.code.value());
    this.dependentTaskIds = new Set(
      dependencies.flatMap((dependency) => [dependency.predecessorTaskId, dependency.successorTaskId])
    );
  }

  toTask(task: Task): WbsImportTaskDto {
    return {
      taskNo: task.taskNo.getValue(),
      name: task.name,
      phaseName: this.phaseNameOf(task),
      plannedManHours: task.getYoteiKosus() ?? 0,
    };
  }

  toDeletedTask(task: Task): WbsImportDeletedTaskDto {
    return {
      ...this.toTask(task),
      workRecordHours: task.getJissekiKosus() ?? 0,
      hasDependencies: task.id !== undefined && this.dependentTaskIds.has(task.id),
    };
  }

  toRenumberedTasks(diff: Pick<WbsImportDiff, 'added' | 'deleted'>): WbsImportRenumberedTaskDto[] {
    return findRenumberedTasks(diff).map(({ deleted, added }) => ({
      name: deleted.name,
      phaseName: this.phaseNameOf(deleted),
      deletedTaskNo: deleted.taskNo.getValue(),
      addedTaskNo: added.taskNo.getValue(),
    }));
  }

  listIrregularTaskNos(tasks: ReadonlyArray<Task>): string[] {
    return tasks
      .map((task) => task.taskNo.getValue())
      .filter((taskNo) => !isStandardTaskNo(taskNo, this.phaseCodes));
  }

  private phaseNameOf(task: Task): string | null {
    return this.phaseNames.get(task.phaseId) ?? null;
  }
}
