import type { BufferItem } from './buffer-item';
import { roundHours } from './buffer-rounding';

/** 残作業を求めるためのタスク */
export type ReserveTask = Readonly<{
  phaseId: number | null;
  /** 基準工数（BAC） */
  baseManHours: number;
  /** 出来高（EV） */
  earnedHours: number;
  /** スコープ変更で追加したタスクなら、その計画変更の記録のID */
  scopeChangeId: number | null;
}>;

export type ReserveAnalysis = Readonly<{
  /** 明細ごとの現在の必要量 */
  items: ReadonlyArray<{ itemId: number; requiredHours: number }>;
  /** 残っているリスク（現在の必要量の合計） */
  requiredHours: number;
  /** 残っている予備（バッファ残） */
  remainingHours: number;
  /** 残っている予備 − 残っているリスク。マイナスなら足りない */
  differenceHours: number;
}>;

/**
 * 残っている予備と、残っているリスクを比べる（docs/specs/15-buffer.md 7.5）。
 * 維持・解放・不足のどれに当たるかは目安なので、差だけを示して PM が判断する。
 */
export function analyzeReserve(args: {
  items: ReadonlyArray<BufferItem>;
  tasks: ReadonlyArray<ReserveTask>;
  /** バッファ残（工数） */
  remainingHours: number;
}): ReserveAnalysis {
  const coveredScopeChangeIds = new Set(
    args.items.flatMap((item) => (item.type === 'RATIO' ? (item.scopeChangeId ?? []) : []))
  );
  const items = args.items.map((item) => ({
    itemId: item.id ?? 0,
    requiredHours: calculateRequiredHours(item, args.tasks, coveredScopeChangeIds),
  }));
  const requiredHours = roundHours(items.reduce((sum, item) => sum + item.requiredHours, 0));
  return {
    items,
    requiredHours,
    remainingHours: args.remainingHours,
    differenceHours: roundHours(args.remainingHours - requiredHours),
  };
}

/** 現在の必要量。リスクは PM の見直しで、比率は進捗で減る */
function calculateRequiredHours(
  item: BufferItem,
  tasks: ReadonlyArray<ReserveTask>,
  coveredScopeChangeIds: ReadonlySet<number>
): number {
  if (item.type === 'RISK') {
    return item.status === 'OPEN' ? roundHours((item.impactHours * item.currentProbabilityPct) / 100) : 0;
  }
  const isTarget = ({ phaseId, scopeChangeId }: ReserveTask): boolean => {
    if (item.scopeChangeId !== null) return scopeChangeId === item.scopeChangeId;
    // スコープ変更を対象にした明細があるタスクは、そちらで数える（同じ残作業を二重に数えない）
    if (scopeChangeId !== null && coveredScopeChangeIds.has(scopeChangeId)) return false;
    return item.phaseId === null || phaseId === item.phaseId;
  };
  const remainingWork = tasks.filter(isTarget).reduce((sum, task) => sum + task.baseManHours - task.earnedHours, 0);
  // 出来高は予定工数で計算するため、予定を基準より増やしたタスクがあると、残作業がマイナスになりうる
  return roundHours((Math.max(0, remainingWork) * item.ratioPct) / 100);
}
