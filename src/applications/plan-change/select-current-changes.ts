import type { BufferLedger } from '@/domains/buffer/buffer-ledger';
import type { PlanChange } from '@/domains/plan-change/plan-change';

/** 有効な確定に対する計画変更だけを選ぶ。確定し直すと当初BACも決め直すので、それより前の記録は数えない */
export function selectCurrentChanges(changes: ReadonlyArray<PlanChange>, ledger: BufferLedger): PlanChange[] {
  const confirmationEntryId = ledger.confirmationEntry?.id;
  return changes.filter((change) => change.confirmationEntryId === confirmationEntryId);
}
