import { roundHours } from '@/domains/buffer/buffer-rounding';
import type { PlanChangeCategory } from '@/types/plan-change';

/** BAC の内訳（工数）。当初BAC ＋ 取り崩し ＋ 区分ごとの増減 ＋ 理由の記録がない差 ＝ 現在のBAC */
export type BacBreakdown = Readonly<{
  initialHours: number;
  /** 取り崩し累計（取り消した分を除く） */
  drawnHours: number;
  /** 計画変更による増減（区分ごと） */
  changedHours: Readonly<Record<PlanChangeCategory, number>>;
  currentHours: number;
  /** 理由の記録がない差。0 でなければ、記録を通さない変更があった */
  unexplainedHours: number;
}>;

/**
 * 当初BACから現在のBACまでの差を、バッファの取り崩しと計画変更の記録で説明する（docs/specs/15-buffer.md 8章）
 * @param args.changes 有効な確定に対する計画変更だけを渡す（確定し直す前の記録は含めない）
 */
export function calculateBacBreakdown(args: {
  initialHours: number;
  drawnHours: number;
  changes: ReadonlyArray<{ category: PlanChangeCategory; deltaHours: number }>;
  currentHours: number;
}): BacBreakdown {
  const sumOf = (changes: ReadonlyArray<{ deltaHours: number }>) =>
    changes.reduce((sum, change) => sum + change.deltaHours, 0);
  const changedHoursOf = (category: PlanChangeCategory) =>
    roundHours(sumOf(args.changes.filter((change) => change.category === category)));
  return {
    initialHours: roundHours(args.initialHours),
    drawnHours: roundHours(args.drawnHours),
    changedHours: {
      SCOPE_CHANGE: changedHoursOf('SCOPE_CHANGE'),
      REPLAN: changedHoursOf('REPLAN'),
      CORRECTION: changedHoursOf('CORRECTION'),
    },
    currentHours: roundHours(args.currentHours),
    // 丸めた値どうしの差は端数が積み重なるため、丸める前の値で求める
    unexplainedHours: roundHours(args.currentHours - args.initialHours - args.drawnHours - sumOf(args.changes)),
  };
}
