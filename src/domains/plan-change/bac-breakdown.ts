import { roundHours } from '@/domains/buffer/buffer-rounding';
import type { PlanChangeCategory } from '@/types/plan-change';

/** BAC の内訳（工数）。当初BAC ＋ 区分ごとの増減 ＋ 理由の記録がない差 ＝ 現在のBAC */
export type BacBreakdown = Readonly<{
  initialHours: number;
  /** 計画変更による増減（区分ごと） */
  changedHours: Readonly<Record<PlanChangeCategory, number>>;
  currentHours: number;
  /** 理由の記録がない差。0 でなければ、記録を通さない変更があった */
  unexplainedHours: number;
}>;

/**
 * 当初BACから現在のBACまでの差を、計画変更の記録で説明する（docs/specs/15-buffer.md 8章）
 * @param args.changes 有効な確定に対する計画変更だけを渡す（確定し直す前の記録は含めない）
 */
export function calculateBacBreakdown(args: {
  initialHours: number;
  changes: ReadonlyArray<{ category: PlanChangeCategory; deltaHours: number }>;
  currentHours: number;
}): BacBreakdown {
  const sumOf = (category: PlanChangeCategory) =>
    roundHours(
      args.changes.filter((change) => change.category === category).reduce((sum, change) => sum + change.deltaHours, 0)
    );
  const changedHours = {
    SCOPE_CHANGE: sumOf('SCOPE_CHANGE'),
    REPLAN: sumOf('REPLAN'),
    CORRECTION: sumOf('CORRECTION'),
  };
  const explained = args.initialHours + changedHours.SCOPE_CHANGE + changedHours.REPLAN + changedHours.CORRECTION;
  return {
    initialHours: roundHours(args.initialHours),
    changedHours,
    currentHours: roundHours(args.currentHours),
    unexplainedHours: roundHours(args.currentHours - explained),
  };
}
