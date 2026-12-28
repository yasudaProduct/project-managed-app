import type {
  BufferItem as BufferItemDb,
  BufferLedgerEntry as BufferLedgerEntryDb,
  BufferPlan as BufferPlanDb,
  Prisma,
} from '@prisma/client';
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import type { BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import type { BufferPlanConfirmation } from '@/domains/buffer/buffer-plan';

/** バッファ計画のテーブルの行と、ドメインの値の相互変換 */

export function toConfirmation(row: BufferPlanDb): BufferPlanConfirmation | null {
  if (row.status !== 'CONFIRMED') return null;
  return {
    initialBacHours: Number(requireColumn(row.initialBacHours, 'initialBacHours')),
    initialBacAmount: Number(requireColumn(row.initialBacAmount, 'initialBacAmount')),
    hourlyRate: Number(requireColumn(row.hourlyRate, 'hourlyRate')),
    rateMethod: requireColumn(row.rateMethod, 'rateMethod'),
  };
}

export function toItem(row: BufferItemDb): BufferItem {
  const common = {
    id: row.id,
    title: row.title,
    securedHours: toNumberOrNull(row.securedHours),
    origin: row.origin,
  };
  if (row.type === 'RISK') {
    return RiskBufferItem.create({
      ...common,
      riskDescription: requireColumn(row.riskDescription, 'riskDescription'),
      impactHours: Number(requireColumn(row.impactHours, 'impactHours')),
      impactBreakdown: requireColumn(row.impactBreakdown, 'impactBreakdown'),
      probabilityLevel: requireColumn(row.probabilityLevel, 'probabilityLevel'),
      probabilityPct: requireColumn(row.probabilityPct, 'probabilityPct'),
      probabilityReason: requireColumn(row.probabilityReason, 'probabilityReason'),
      releaseCondition: requireColumn(row.releaseCondition, 'releaseCondition'),
      status: requireColumn(row.riskStatus, 'riskStatus'),
      currentProbabilityLevel: requireColumn(row.currentProbabilityLevel, 'currentProbabilityLevel'),
      currentProbabilityPct: requireColumn(row.currentProbabilityPct, 'currentProbabilityPct'),
    });
  }
  return RatioBufferItem.create({
    ...common,
    phaseId: row.phaseId,
    ratioPct: Number(requireColumn(row.ratioPct, 'ratioPct')),
    ratioReason: requireColumn(row.ratioReason, 'ratioReason'),
    releaseCondition: row.releaseCondition,
    targetHours: toNumberOrNull(row.targetHours),
    scopeChangeId: row.scopeChangeId,
  });
}

/** 種別を変えたときに前の種別の値が残らないよう、使わない列には NULL を書く */
export function toItemColumns(item: BufferItem) {
  const risk = item.type === 'RISK' ? item : null;
  const ratio = item.type === 'RATIO' ? item : null;
  return {
    type: item.type,
    origin: item.origin,
    title: item.title,
    releaseCondition: item.releaseCondition,
    riskDescription: risk?.riskDescription ?? null,
    impactHours: risk?.impactHours ?? null,
    impactBreakdown: risk?.impactBreakdown ?? null,
    probabilityLevel: risk?.probabilityLevel ?? null,
    probabilityPct: risk?.probabilityPct ?? null,
    probabilityReason: risk?.probabilityReason ?? null,
    phaseId: ratio?.phaseId ?? null,
    ratioPct: ratio?.ratioPct ?? null,
    ratioReason: ratio?.ratioReason ?? null,
    scopeChangeId: ratio?.scopeChangeId ?? null,
    ...toMutableItemColumns(item),
  } satisfies Omit<Prisma.BufferItemUncheckedCreateInput, 'planId'>;
}

/** 確定・確定の取り消し・見直しで変わる列（根拠の列は、登録した後は変わらない） */
export function toMutableItemColumns(item: BufferItem) {
  const risk = item.type === 'RISK' ? item : null;
  return {
    securedHours: item.securedHours,
    targetHours: item.type === 'RATIO' ? item.targetHours : null,
    riskStatus: risk?.status ?? null,
    currentProbabilityLevel: risk?.currentProbabilityLevel ?? null,
    currentProbabilityPct: risk?.currentProbabilityPct ?? null,
  } satisfies Prisma.BufferItemUncheckedUpdateInput;
}

export function toLedgerEntry(row: BufferLedgerEntryDb): BufferLedgerEntry {
  const common = {
    id: row.id,
    entryDate: row.entryDate,
    hours: Number(row.hours),
    amount: Number(row.amount),
    decidedBy: row.decidedBy,
  };
  if (row.type === 'CONFIRM') return { ...common, type: 'CONFIRM', reason: null };

  const withReason = { ...common, reason: requireColumn(row.reason, 'reason') };
  switch (row.type) {
    case 'CONFIRM_CANCEL':
      return { ...withReason, type: 'CONFIRM_CANCEL' };
    case 'ADDITION':
      return {
        ...withReason,
        type: 'ADDITION',
        itemId: requireColumn(row.itemId, 'itemId'),
        approver: requireColumn(row.approver, 'approver'),
        approvedOn: requireColumn(row.approvedOn, 'approvedOn'),
      };
    case 'DRAWDOWN':
      return {
        ...withReason,
        type: 'DRAWDOWN',
        cause: requireColumn(row.drawdownCause, 'drawdownCause'),
        itemId: row.itemId,
        task: {
          taskId: requireColumn(row.taskId, 'taskId'),
          taskNo: requireColumn(row.taskNo, 'taskNo'),
          name: requireColumn(row.taskName, 'taskName'),
        },
      };
    case 'DRAWDOWN_CANCEL':
      return {
        ...withReason,
        type: 'DRAWDOWN_CANCEL',
        canceledEntryId: requireColumn(row.canceledEntryId, 'canceledEntryId'),
        taskHandling: requireColumn(row.taskHandling, 'taskHandling'),
      };
    case 'RELEASE':
      return {
        ...withReason,
        type: 'RELEASE',
        itemId: requireColumn(row.itemId, 'itemId'),
        destination: requireColumn(row.releaseDestination, 'releaseDestination'),
      };
  }
}

export function toLedgerColumns(entry: BufferLedgerEntry) {
  return {
    type: entry.type,
    entryDate: entry.entryDate,
    hours: entry.hours,
    amount: entry.amount,
    reason: entry.reason,
    decidedBy: entry.decidedBy,
    ...toTypeSpecificColumns(entry),
  } satisfies Omit<Prisma.BufferLedgerEntryUncheckedCreateInput, 'planId'>;
}

/** 台帳の種類ごとの列。使わない列は NULL のままにする */
function toTypeSpecificColumns(entry: BufferLedgerEntry) {
  switch (entry.type) {
    case 'CONFIRM':
    case 'CONFIRM_CANCEL':
      return {};
    case 'ADDITION':
      return { itemId: entry.itemId, approver: entry.approver, approvedOn: entry.approvedOn };
    case 'DRAWDOWN':
      return {
        itemId: entry.itemId,
        drawdownCause: entry.cause,
        taskId: entry.task.taskId,
        taskNo: entry.task.taskNo,
        taskName: entry.task.name,
      };
    case 'DRAWDOWN_CANCEL':
      return { canceledEntryId: entry.canceledEntryId, taskHandling: entry.taskHandling };
    case 'RELEASE':
      return { itemId: entry.itemId, releaseDestination: entry.destination };
  }
}

export function toNumberOrNull(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

/** 種別・状態に応じて必ず入っているはずの列が空なら、壊れたデータとして扱う */
export function requireColumn<T>(value: T | null, column: string): T {
  if (value === null) throw new Error(`バッファのデータが不正です（${column} が空）`);
  return value;
}
