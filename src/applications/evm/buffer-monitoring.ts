import {
  evaluateBufferConsumption,
  forecastRemainingAtCompletion,
  type BufferConsumption,
  type BufferZone,
  type BufferZoneMargins,
} from '@/domains/buffer/buffer-consumption';
import type { BufferLedger, BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import type { BufferPlan } from '@/domains/buffer/buffer-plan';
import { roundHours } from '@/domains/buffer/buffer-rounding';
import type { EvmMetrics } from '@/domains/evm/evm-metrics';
import type { PlanChange } from '@/domains/plan-change/plan-change';
import type { BufferReleaseDestination } from '@/types/buffer';
import type { EvmCalculationMode } from '@/types/evm';
import { DEFAULT_PROJECT_SETTINGS } from '@/types/project-settings';
import type { ProjectSettingsData } from './iwbs-evm-repository';

/**
 * バッファの消化と判定（docs/specs/15-buffer.md 9章）。量の単位は計算モードに合わせる。
 * 未確定のうちは確保量が決まっていないため、消化も判定も出さない
 */
export type EvmBufferStatus =
  | { status: 'UNCONFIRMED' }
  | ({
      status: 'CONFIRMED';
      /** 着地見込み（完了時のバッファ残見込み）。出来高がまだなく、EAC を計算できないときは null */
      forecastRemaining: number | null;
    } & BufferConsumption &
      BufferZoneMargins);

/** フィーバーチャートの1点 */
export type BufferTrajectoryPoint = {
  /** 確認日（ISO） */
  date: string;
  /** 出来高率(%) */
  progressPct: number;
  /** 消化率(%)。すべて解放して分母がないときは null */
  consumptionPct: number | null;
  zone: BufferZone;
};

/** 消化の内訳。量の単位は計算モードに合わせる */
export type BufferConsumptionBreakdown = {
  overrun: {
    /** 全体の超過 = max(0, AC − EV) */
    total: number;
    /** 工程ごとの AC − EV（差のある工程だけ）。合計は全体の AC − EV と一致し、予算内の工程はマイナスになる */
    phases: { key: string; name: string; value: number }[];
  };
  drawdown: {
    total: number;
    /** 理由が「リスクの発生」の取り崩し（リスクの明細ごと） */
    risks: { itemId: number; title: string; value: number }[];
    /** 理由が「計画漏れ」の取り崩し */
    omission: number;
  };
  /** 解放の履歴。消化には数えない */
  releases: {
    id: number;
    entryDate: string;
    itemTitle: string;
    destination: BufferReleaseDestination;
    reason: string;
    value: number;
  }[];
};

/** バッファの監視。確定後だけ表示する */
export type BufferMonitoring = {
  /** 確定日から今日までの軌跡（古い順。最後の点は現在の値） */
  trajectory: BufferTrajectoryPoint[];
  breakdown: BufferConsumptionBreakdown;
  /** スコープ変更で増えた工数のうち、バッファを追加した記録がない分。計算モードによらず工数 */
  unbufferedScopeHours: number;
};

/** 台帳から求めた量と EVM のメトリクスから、バッファの消化と判定を求める。金額で見るかはメトリクスに合わせる */
export function evaluateBuffer(
  { totals }: BufferLedger,
  metrics: EvmMetrics,
  settings: ProjectSettingsData | null
): EvmBufferStatus {
  if (totals === null) return { status: 'UNCONFIRMED' };

  const margins: BufferZoneMargins = {
    healthyMarginPt: settings?.bufferHealthyMarginPt ?? DEFAULT_PROJECT_SETTINGS.bufferHealthyMarginPt,
    criticalMarginPt: settings?.bufferCriticalMarginPt ?? DEFAULT_PROJECT_SETTINGS.bufferCriticalMarginPt,
  };
  const consumption = evaluateBufferConsumption({
    totals: metrics.calculationMode === 'cost' ? totals.amount : totals.hours,
    ev: metrics.ev,
    ac: metrics.ac,
    bac: metrics.bac,
    margins,
  });
  return {
    status: 'CONFIRMED',
    ...consumption,
    forecastRemaining: metrics.isForecastable ? forecastRemainingAtCompletion(consumption.unused, metrics) : null,
    ...margins,
  };
}

/** フィーバーチャートの1点。未確定の時点なら空 */
export function toTrajectoryPoint(date: Date, buffer: EvmBufferStatus): BufferTrajectoryPoint[] {
  if (buffer.status === 'UNCONFIRMED') return [];
  const { progressPct, consumptionPct, zone } = buffer;
  return [{ date: date.toISOString(), progressPct, consumptionPct, zone }];
}

/** 何がバッファを減らしているかを、超過・取り崩し・解放に分けて示す */
export function buildConsumptionBreakdown(args: {
  plan: BufferPlan;
  ledger: BufferLedger;
  /** 全体の超過（カードに表示する値） */
  overrun: number;
  /** 工程ごとの EV と AC。合計が全体と一致するもの（タスクに紐付かない実績の行も含む） */
  phases: ReadonlyArray<{ key: string; name: string; ev: number; ac: number }>;
  calculationMode: EvmCalculationMode;
}): BufferConsumptionBreakdown {
  const { plan, ledger, calculationMode } = args;
  const valueOf = (entry: BufferLedgerEntry) => (calculationMode === 'cost' ? entry.amount : entry.hours);
  const sumOf = (entries: ReadonlyArray<BufferLedgerEntry>) =>
    roundHours(entries.reduce((sum, entry) => sum + valueOf(entry), 0));

  const drawdowns = ledger.activeDrawdowns;
  const risks = plan.items.flatMap((item) => {
    const entries = drawdowns.filter((entry) => entry.itemId !== null && entry.itemId === item.id);
    return entries.length > 0 ? [{ itemId: item.id ?? 0, title: item.title, value: sumOf(entries) }] : [];
  });

  return {
    overrun: {
      total: args.overrun,
      phases: args.phases
        .map(({ key, name, ev, ac }) => ({ key, name, value: roundHours(ac - ev) }))
        .filter(({ value }) => value !== 0),
    },
    drawdown: {
      total: sumOf(drawdowns),
      risks,
      omission: sumOf(drawdowns.filter(({ cause }) => cause === 'OMISSION')),
    },
    releases: ledger.releases.map((entry) => ({
      id: entry.id ?? 0,
      entryDate: entry.entryDate.toISOString(),
      itemTitle: plan.items.find((item) => item.id === entry.itemId)?.title ?? '',
      destination: entry.destination,
      reason: entry.reason,
      value: valueOf(entry),
    })),
  };
}

/** スコープ変更で増えた工数のうち、その範囲を対象にバッファを追加した記録がない分の合計 */
export function sumUnbufferedScopeHours(plan: BufferPlan, changes: ReadonlyArray<PlanChange>): number {
  return roundHours(
    changes
      .filter(({ id, category, deltaHours }) => {
        return category === 'SCOPE_CHANGE' && deltaHours > 0 && !plan.hasBufferForScopeChange(id);
      })
      .reduce((sum, { deltaHours }) => sum + deltaHours, 0)
  );
}

/**
 * 確定した後に加わったタスクと、加わった日。
 * 取り崩しを取り消して計画変更に付け替えたタスクは、取り崩したときから数える
 */
export function mapTaskAddedDates(ledger: BufferLedger, changes: ReadonlyArray<PlanChange>): Map<number, Date> {
  const added = [
    ...changes.flatMap(({ changedOn, items }) =>
      items.flatMap(({ type, taskId }) => (type === 'ADD' ? { taskId, date: changedOn } : []))
    ),
    ...ledger.entries.flatMap((entry) =>
      entry.type === 'DRAWDOWN' ? { taskId: entry.task.taskId, date: entry.entryDate } : []
    ),
  ];
  // 後ろにある方（取り崩し）で上書きする
  return new Map(added.flatMap(({ taskId, date }): [number, Date][] => (taskId === null ? [] : [[taskId, date]])));
}
