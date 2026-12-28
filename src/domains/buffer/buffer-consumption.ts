import { roundHours } from './buffer-rounding';
import type { BufferTotals } from './buffer-ledger';

/** 判定（健全／注意／危険） */
export type BufferZone = 'healthy' | 'warning' | 'critical';

/** 判定の境界（プロジェクト設定。単位は%ポイント） */
export type BufferZoneMargins = Readonly<{
  /** 消化率が「出来高率 ＋ この値」以下なら健全 */
  healthyMarginPt: number;
  /** 消化率が「出来高率 ＋ この値」以下なら注意、超えたら危険 */
  criticalMarginPt: number;
}>;

/** totals・ev・ac・bac は同じ単位（工数または金額）で渡す */
export type BufferConsumptionInput = Readonly<{
  totals: BufferTotals;
  ev: number;
  ac: number;
  /** タスクだけの BAC（バッファは含まない） */
  bac: number;
  margins: BufferZoneMargins;
}>;

export type BufferConsumption = Readonly<{
  /** 確保量 */
  secured: number;
  /** 未使用の枠 = 確保量 − 取り崩し累計 − 解放累計 */
  unused: number;
  /** 現在の超過 = max(0, AC − EV) */
  overrun: number;
  /** バッファ残 = 未使用の枠 − 現在の超過。不足はマイナスで表す */
  remaining: number;
  /** 消化量 = 取り崩し累計 ＋ 現在の超過 */
  consumed: number;
  /** 消化率(%)。すべて解放して分母がなくなったときは null */
  consumptionPct: number | null;
  /** 出来高率(%) */
  progressPct: number;
  zone: BufferZone;
}>;

/**
 * バッファの消化と判定を計算する（docs/specs/15-buffer.md 7.2・9章）。
 * 「バッファの減り方が、作業の進み方より速くないか」を見る。解放は消化に数えず、分母から外す。
 */
export function evaluateBufferConsumption(input: BufferConsumptionInput): BufferConsumption {
  const { totals, ev, ac, bac, margins } = input;
  const overrun = roundHours(Math.max(0, ac - ev));
  const unused = roundHours(totals.secured - totals.drawn - totals.released);
  const consumed = roundHours(totals.drawn + overrun);
  const available = totals.secured - totals.released;
  const consumptionPct = available > 0 ? (consumed * 100) / available : null;
  const progressPct = bac > 0 ? (ev * 100) / bac : 0;

  return {
    secured: totals.secured,
    unused,
    overrun,
    remaining: roundHours(unused - overrun),
    consumed,
    consumptionPct,
    progressPct,
    zone: judgeZone(consumptionPct, consumed, progressPct, margins),
  };
}

function judgeZone(
  consumptionPct: number | null,
  consumed: number,
  progressPct: number,
  margins: BufferZoneMargins
): BufferZone {
  if (consumptionPct === null) return consumed > 0 ? 'critical' : 'healthy';
  if (consumptionPct >= 100) return 'critical';
  if (consumptionPct <= progressPct + margins.healthyMarginPt) return 'healthy';
  if (consumptionPct <= progressPct + margins.criticalMarginPt) return 'warning';
  return 'critical';
}
