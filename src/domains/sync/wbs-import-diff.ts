import type { Task } from '@/domains/task/task';
import type { WbsImportChangedField, WbsImportSummary } from '@/types/wbs-import';
import { UNTITLED_TASK_NAME } from './excel-wbs';

export interface WbsImportDiff {
  added: Task[];
  changed: { before: Task; after: Task; changedFields: WbsImportChangedField[] }[];
  unchanged: Task[];
  deleted: Task[];
  summary: WbsImportSummary;
}

/**
 * ExcelのWBSから作ったタスクと、今の有効なタスクの差分をタスクNoで照合して求める。
 * インポートのプレビューと実行の両方で使い、確認した内容と実行結果の数え方を揃える。
 */
export function buildWbsImportDiff(importedTasks: Task[], activeTasks: Task[]): WbsImportDiff {
  const activeByTaskNo = new Map(activeTasks.map((task) => [task.taskNo.getValue(), task]));
  const importedTaskNos = new Set(importedTasks.map((task) => task.taskNo.getValue()));

  const added: Task[] = [];
  const changed: WbsImportDiff['changed'] = [];
  const unchanged: Task[] = [];
  for (const after of importedTasks) {
    const before = activeByTaskNo.get(after.taskNo.getValue());
    if (!before) {
      added.push(after);
      continue;
    }
    const changedFields = listChangedFields(before, after);
    if (changedFields.length > 0) changed.push({ before, after, changedFields });
    else unchanged.push(after);
  }
  const deleted = activeTasks.filter((task) => !importedTaskNos.has(task.taskNo.getValue()));

  return {
    added,
    changed,
    unchanged,
    deleted,
    summary: {
      addedCount: added.length,
      changedCount: changed.length,
      unchangedCount: unchanged.length,
      deletedCount: deleted.length,
    },
  };
}

function listChangedFields(before: Task, after: Task): WbsImportChangedField[] {
  const comparisons: [WbsImportChangedField, unknown, unknown][] = [
    ['name', before.name, after.name],
    ['phase', before.phaseId, after.phaseId],
    ['assignee', before.assigneeId, after.assigneeId],
    ['status', before.getStatus(), after.getStatus()],
    // 進捗率の未入力は 0% として保存される
    ['progressRate', before.progressRate ?? 0, after.progressRate ?? 0],
    [
      'baseline',
      periodKey(before.getKijunStart(), before.getKijunEnd(), before.getKijunKosus()),
      periodKey(after.getKijunStart(), after.getKijunEnd(), after.getKijunKosus()),
    ],
    [
      'plan',
      periodKey(before.getYoteiStart(), before.getYoteiEnd(), before.getYoteiKosus()),
      periodKey(after.getYoteiStart(), after.getYoteiEnd(), after.getYoteiKosus()),
    ],
  ];
  return comparisons.filter(([, a, b]) => a !== b).map(([field]) => field);
}

/** 日程は日付だけを保存するため、日付（UTC）と工数で比べる */
function periodKey(start: Date | undefined, end: Date | undefined, kosu: number | undefined): string {
  return [start?.toISOString().slice(0, 10), end?.toISOString().slice(0, 10), kosu].join('|');
}

/**
 * タスクNoの付け替えの疑い（削除と追加のうち、名前と工程が同じもの）を組にして返す。
 * 付け替えは「削除＋追加」として扱われ、作業実績や依存関係とのつながりが切れるため、プレビューで警告する。
 */
export function findRenumberedTasks(
  diff: Pick<WbsImportDiff, 'added' | 'deleted'>
): { deleted: Task; added: Task }[] {
  const candidates = [...diff.added];
  const pairs: { deleted: Task; added: Task }[] = [];
  for (const deleted of diff.deleted) {
    if (deleted.name === UNTITLED_TASK_NAME) continue;
    const index = candidates.findIndex(
      (added) => added.name === deleted.name && added.phaseId === deleted.phaseId
    );
    if (index === -1) continue;
    const [added] = candidates.splice(index, 1);
    pairs.push({ deleted, added });
  }
  return pairs;
}

/** タスクNoが「工程コード-4桁の連番」の形式か（工程コードはそのWBSにあるもの） */
export function isStandardTaskNo(taskNo: string, phaseCodes: string[]): boolean {
  return phaseCodes.some(
    (code) => taskNo.startsWith(`${code}-`) && /^\d{4}$/.test(taskNo.slice(code.length + 1))
  );
}
