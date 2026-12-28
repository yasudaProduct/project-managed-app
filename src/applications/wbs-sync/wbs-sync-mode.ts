import type { WbsSyncMode } from '@/types/wbs-sync-mode';

export type { WbsSyncMode };

/**
 * ジョブのoptionsからWBSのインポートのモードを解決する。
 * 既定は 'diff'（差分）。'replace' を明示した場合のみ洗い替え。不正値も 'diff'。
 */
export function resolveWbsSyncMode(
  options: Record<string, unknown> | undefined
): WbsSyncMode {
  return options?.syncMode === 'replace' ? 'replace' : 'diff';
}

/**
 * ジョブのoptionsから、プレビューで確認した削除のタスクNoを取り出す。
 * 指定がない・不正な場合は、確認済みの削除はないものとして扱う（削除があれば実行時に中止される）。
 */
export function resolveConfirmedDeletedTaskNos(
  options: Record<string, unknown> | undefined
): string[] {
  const taskNos = options?.confirmedDeletedTaskNos;
  if (!Array.isArray(taskNos)) return [];
  return taskNos.filter((taskNo): taskNo is string => typeof taskNo === 'string');
}
