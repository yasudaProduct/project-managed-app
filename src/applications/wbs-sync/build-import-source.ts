import { UNTITLED_TASK_NAME, type ExcelWbs, type ValidationError } from '@/domains/wbs-sync/excel-wbs';
import { WbsDataMapper } from '@/domains/wbs-sync/wbs-data-mapper';
import type { Phase } from '@/domains/phase/phase';
import { Task } from '@/domains/task/task';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import type { WbsAssignee } from '@/domains/wbs/wbs-assignee';

/** Excelの行から作ったタスクと、その組み立てに使った情報 */
export interface ImportSource {
  tasks: Task[];
  phases: Phase[];
  assignees: WbsAssignee[];
}

/** 全Excel行からタスクを組み立てる。組み立てられない行は検証エラーとして集める */
export function buildImportSource(args: {
  wbsId: number;
  excelData: ExcelWbs[];
  phases: Phase[];
  assignees: WbsAssignee[];
}): ImportSource & { validationErrors: ValidationError[] } {
  const { wbsId, excelData, phases, assignees } = args;
  const phaseNameToId = new Map<string, number>(); // <フェーズ名, フェーズID>
  for (const phase of phases) {
    if (phase.name && phase.id !== undefined) phaseNameToId.set(phase.name, phase.id);
  }

  const validationErrors = detectDuplicateTaskNos(excelData);
  const tasks: Task[] = [];
  for (const excelWbs of excelData) {
    try {
      tasks.push(buildTaskDomainFromExcel({ excelWbs, wbsId, phaseNameToId, assignees }));
    } catch (error) {
      const field = getErrorField(error);
      validationErrors.push({
        taskNo: excelWbs.WBS_ID,
        field,
        message: error instanceof Error ? error.message : String(error),
        value: getFieldValue(excelWbs, field),
        rowNumber: excelWbs.ROW_NO,
      });
    }
  }
  return { tasks, validationErrors, phases, assignees };
}

/**
 * Excel内のタスクNo（WBS_ID）重複を検出する。
 * 重複を許すと、両方新規なら (taskNo, wbsId) ユニーク制約違反でトランザクション全体が
 * 不透明なエラーで失敗し、既存taskNoへの更新なら後勝ちの黙った上書き＋同一タスクの
 * スナップショット二重記録（EVM二重計上）が起きるため、事前検証で全件中断する。
 */
function detectDuplicateTaskNos(rows: ExcelWbs[]): ValidationError[] {
  const rowNumbersByTaskNo = new Map<string, number[]>();
  for (const data of rows) {
    const rowNumber = data.ROW_NO;
    if (!data.WBS_ID) continue; // 空のタスクNoは行検証（必須チェック）側で報告される
    const list = rowNumbersByTaskNo.get(data.WBS_ID);
    if (list) list.push(rowNumber);
    else rowNumbersByTaskNo.set(data.WBS_ID, [rowNumber]);
  }

  const errors: ValidationError[] = [];
  for (const [taskNo, rowNumbers] of rowNumbersByTaskNo) {
    if (rowNumbers.length > 1) {
      errors.push({
        taskNo,
        field: 'taskNo',
        message: `タスクNo「${taskNo}」がExcel内で重複しています（行: ${rowNumbers.join(', ')}）`,
        value: taskNo,
        rowNumber: rowNumbers[0],
      });
    }
  }
  return errors;
}

// ExcelWbsからTaskドメインを構築
function buildTaskDomainFromExcel(args: {
  excelWbs: ExcelWbs,
  wbsId: number,
  phaseNameToId: Map<string, number>,
  assignees: WbsAssignee[],
}): Task {
  const { excelWbs, wbsId, phaseNameToId, assignees } = args;
  const { task, periods } = WbsDataMapper.toAppWbs(excelWbs);

  // 必須フィールドチェック
  if (!task.taskNo) {
    throw new Error('タスクNoは必須です');
  }
  if (!task.name || (task.name as string).trim() === '') {
    // TODO: よくわからないデータがまぎれこんでいるので一時的に空のタスク名を許容する。 スキップするか必須とするか検討
    task.name = UNTITLED_TASK_NAME;
    // throw new Error('タスク名は必須です');
  }
  if (!excelWbs.PHASE) {
    throw new Error('フェーズは必須です');
  }

  // フェーズの存在チェック
  const phaseId = phaseNameToId.get(excelWbs.PHASE);
  if (!phaseId) {
    throw new Error(`フェーズ「${excelWbs.PHASE}」が見つかりません`);
  }

  // 担当者の存在チェック（担当者が指定されている場合のみ）
  let assigneeId: number | undefined = undefined;
  if (excelWbs.TANTO) {
    const foundAssigneeId = findAssigneeIdFromDomain(excelWbs.TANTO, assignees);
    if (!foundAssigneeId) {
      throw new Error(`担当者「${excelWbs.TANTO}」が見つかりません`);
    }
    assigneeId = foundAssigneeId;
  }

  // ドメイン制約に合わせて変換
  const taskNo = TaskNo.reconstruct(task.taskNo as string);
  const name = task.name as string;
  const status = new TaskStatus({ status: task.status as ReturnType<TaskStatus['getStatus']> });

  return Task.create({
    taskNo,
    wbsId,
    name,
    status,
    phaseId,
    assigneeId,
    periods,
    progressRate: task.progressRate as number | undefined,
  });
}

// 担当者名から担当者IDを取得
function findAssigneeIdFromDomain(tantoName: string | null, assignees: WbsAssignee[]): number | null {
  if (!tantoName) return null;
  const found = assignees.find(a => a.userName === tantoName);
  return found && found.id !== undefined ? found.id : null;
}

// エラーからフィールド名を推測
function getErrorField(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('タスクNo')) return 'taskNo';
  if (message.includes('タスク名')) return 'name';
  if (message.includes('ステータス')) return 'status';
  if (message.includes('担当者')) return 'assignee';
  if (message.includes('フェーズ')) return 'phase';
  return 'unknown';
}

// フィールドの値を取得
function getFieldValue(excelWbs: ExcelWbs, field: string): unknown {
  switch (field) {
    case 'taskNo': return excelWbs.WBS_ID;
    case 'name': return excelWbs.TASK;
    case 'status': return excelWbs.STATUS;
    case 'assignee': return excelWbs.TANTO;
    case 'phase': return excelWbs.PHASE;
    default: return undefined;
  }
}
