import { roundHours } from '@/domains/buffer/buffer-rounding';
import { calculateBacBreakdown } from '@/domains/plan-change/bac-breakdown';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import { PLAN_CHANGE_CATEGORIES } from '@/types/plan-change';
import type { BacBreakdownDto } from './plan-change-dto';

/** 計画変更の記録から、画面に渡す BAC の内訳を組み立てる。確定し直す前の記録は数えない */
export function buildBacBreakdown(args: {
  initialHours: number;
  currentHours: number;
  /** 有効な確定（台帳の確定の記録のID） */
  confirmationEntryId: number;
  changes: ReadonlyArray<PlanChange>;
}): BacBreakdownDto {
  const changes = args.changes.filter((change) => change.confirmationEntryId === args.confirmationEntryId);
  const { changedHours, ...totals } = calculateBacBreakdown({
    initialHours: args.initialHours,
    changes,
    currentHours: args.currentHours,
  });
  return {
    ...totals,
    categories: PLAN_CHANGE_CATEGORIES.map((category) => ({
      category,
      deltaHours: changedHours[category],
      changes: changes
        .filter((change) => change.category === category)
        .map((change) => ({
          id: change.id ?? 0,
          changedOn: change.changedOn.toISOString(),
          deltaHours: roundHours(change.deltaHours),
          description: change.description,
          approval: change.approval && { isPaid: change.approval.isPaid, approver: change.approval.approver },
        })),
    })),
  };
}
