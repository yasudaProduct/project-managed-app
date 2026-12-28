import { Task } from '@/domains/task/task';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { WbsImportChangedField } from '@/types/wbs-import';
import { buildWbsImportDiff } from './wbs-import-diff';

/** 確定後に、既存のタスクへ取り込む項目。基準・状態・進捗率は、承認された計画と運用中の値を守るため取り込まない */
const IMPORTED_FIELDS: ReadonlyArray<WbsImportChangedField> = ['name', 'phase', 'assignee', 'plan'];

export interface ConfirmedWbsImportDiff {
  /** 追加できるタスク。未着手・0%で作る */
  added: Task[];
  /** 基準の日程か工数がなく、追加できないタスク */
  unaddable: Task[];
  /** 取り込む項目が変わるタスク。after は、今の基準・状態・進捗率を残した変更後のタスク */
  changed: { before: Task; after: Task; changedFields: WbsImportChangedField[] }[];
  /** 取り込む項目が変わらないタスクの件数 */
  unchangedCount: number;
  /** Excelにないタスク。削除するものを選ぶ */
  deletable: Task[];
  /** 取り崩しで作ったタスクのうち、Excelと違うか、Excelにないもの。変更も削除もしない */
  protectedTasks: { task: Task; changedFields: WbsImportChangedField[]; isMissing: boolean }[];
  /** 取り込まない項目に違いがあるタスク */
  ignored: { task: Task; ignoredFields: WbsImportChangedField[] }[];
}

/**
 * バッファ計画の確定後の差分を求める（docs/plans/excel-wbs-import-as-input-aid.md 3章）。
 * @param isDrawnTask 取り消されていない取り崩しで作ったタスクか
 */
export function buildConfirmedWbsImportDiff(
  importedTasks: Task[],
  activeTasks: Task[],
  isDrawnTask: (taskId: number | undefined) => boolean
): ConfirmedWbsImportDiff {
  const { added, changed, unchanged, deleted } = buildWbsImportDiff(importedTasks, activeTasks);
  const comparisons = changed.map(({ before, after, changedFields }) => ({
    before,
    after: mergePlan(before, after),
    changedFields: changedFields.filter((field) => IMPORTED_FIELDS.includes(field)),
    ignoredFields: changedFields.filter((field) => !IMPORTED_FIELDS.includes(field)),
    isDrawn: isDrawnTask(before.id),
  }));
  const hasPlanChange = ({ changedFields }: { changedFields: WbsImportChangedField[] }) => changedFields.length > 0;

  return {
    added: added.filter(hasBaseline).map(toNewTask),
    unaddable: added.filter((task) => !hasBaseline(task)),
    changed: comparisons
      .filter((task) => !task.isDrawn && hasPlanChange(task))
      .map(({ before, after, changedFields }) => ({ before, after, changedFields })),
    unchangedCount: unchanged.length + comparisons.filter((task) => !hasPlanChange(task)).length,
    deletable: deleted.filter((task) => !isDrawnTask(task.id)),
    protectedTasks: [
      ...comparisons
        .filter((task) => task.isDrawn && hasPlanChange(task))
        .map(({ before, changedFields }) => ({ task: before, changedFields, isMissing: false })),
      ...deleted
        .filter((task) => isDrawnTask(task.id))
        .map((task) => ({ task, changedFields: [], isMissing: true })),
    ],
    ignored: comparisons
      .filter(({ isDrawn, ignoredFields }) => !isDrawn && ignoredFields.length > 0)
      .map(({ before, ignoredFields }) => ({ task: before, ignoredFields })),
  };
}

/** 今のタスクに、名前・工程・担当者・予定だけを取り込んだタスク */
function mergePlan(current: Task, imported: Task): Task {
  const periodsOf = (task: Task, isPlan: boolean) =>
    (task.periods ?? []).filter((period) => (period.type.type === 'YOTEI') === isPlan);
  if (current.id === undefined) throw new Error('今のタスクにIDがありません');
  return Task.createFromDb({
    id: current.id,
    taskNo: current.taskNo,
    wbsId: current.wbsId,
    name: imported.name,
    phaseId: imported.phaseId,
    assigneeId: imported.assigneeId,
    status: current.status,
    progressRate: current.progressRate,
    periods: [...periodsOf(current, false), ...periodsOf(imported, true)],
    workRecords: current.workRecords,
  });
}

/** 状態と進捗率は取り込まず、未着手・0%で始める */
function toNewTask({ taskNo, wbsId, name, phaseId, assigneeId, periods }: Task): Task {
  return Task.create({
    taskNo,
    wbsId,
    name,
    phaseId,
    assigneeId,
    periods,
    status: new TaskStatus({ status: 'NOT_STARTED' }),
  });
}

/** 基準（日程と工数）がそろっているか。工数の 0h は、基準ありとして扱う */
function hasBaseline(task: Task): boolean {
  return task.getKijunStart() !== undefined && task.getKijunEnd() !== undefined && task.getKijunKosus() !== undefined;
}
