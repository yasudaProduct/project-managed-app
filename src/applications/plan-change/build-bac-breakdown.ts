import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import { calculateBacBreakdown } from '@/domains/plan-change/bac-breakdown';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import { PLAN_CHANGE_CATEGORIES } from '@/types/plan-change';
import type { BacBreakdownDto } from './plan-change-dto';

/** 台帳と計画変更の記録から、画面に渡す BAC の内訳を組み立てる。確定し直す前の記録は数えない */
export function buildBacBreakdown(args: {
  initialHours: number;
  currentHours: number;
  /** 確定中の台帳 */
  ledger: BufferLedger;
  changes: ReadonlyArray<PlanChange>;
}): BacBreakdownDto {
  const { activeDrawdowns, confirmationEntry } = args.ledger;
  const changes = args.changes.filter((change) => change.confirmationEntryId === confirmationEntry?.id);
  const { changedHours, drawnHours, ...totals } = calculateBacBreakdown({
    initialHours: args.initialHours,
    drawnHours: activeDrawdowns.reduce((sum, entry) => sum + entry.hours, 0),
    changes,
    currentHours: args.currentHours,
  });
  return {
    ...totals,
    drawdown: {
      hours: drawnHours,
      entries: activeDrawdowns.map((entry) => ({
        id: entry.id ?? 0,
        entryDate: entry.entryDate.toISOString(),
        hours: entry.hours,
        cause: entry.cause,
        reason: entry.reason,
        taskNo: entry.task.taskNo,
        taskName: entry.task.name,
      })),
    },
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
