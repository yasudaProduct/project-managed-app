import { calculateUnused, type BufferTotals } from './buffer-ledger';
import { roundHours } from './buffer-rounding';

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

/** 今使える量 */
export type BufferBalance = Readonly<{
  /** 未使用の枠 = 確保量 − 取り崩し累計 − 解放累計 */
  unused: number;
  /** 現在の超過 = max(0, AC − EV) */
  overrun: number;
  /** バッファ残 = 未使用の枠 − 現在の超過。不足はマイナスで表す */
  remaining: number;
}>;

export type BufferConsumption = BufferBalance &
  Readonly<{
    /** 確保量 */
    secured: number;
    /** 消化量 = 取り崩し累計 ＋ 現在の超過 */
    consumed: number;
    /** 消化率(%)。すべて解放して分母がなくなったときは null */
    consumptionPct: number | null;
    /** 出来高率(%) */
    progressPct: number;
    zone: BufferZone;
  }>;

/** 未使用の枠・現在の超過・バッファ残を計算する。totals・ev・ac は同じ単位で渡す */
export function calculateBufferBalance(
  totals: BufferTotals,
  { ev, ac }: Readonly<{ ev: number; ac: number }>
): BufferBalance {
  const unused = calculateUnused(totals);
  const overrun = roundHours(Math.max(0, ac - ev));
  return { unused, overrun, remaining: roundHours(unused - overrun) };
}

/**
 * バッファの消化と判定を計算する（docs/specs/15-buffer.md 7.2・9章）。
 * 「バッファの減り方が、作業の進み方より速くないか」を見る。解放は消化に数えず、分母から外す。
 */
export function evaluateBufferConsumption(input: BufferConsumptionInput): BufferConsumption {
  const { totals, ev, ac, bac, margins } = input;
  const balance = calculateBufferBalance(totals, { ev, ac });
  const consumed = roundHours(totals.drawn + balance.overrun);
  const available = totals.secured - totals.released;
  const consumptionPct = available > 0 ? (consumed * 100) / available : null;
  const progressPct = bac > 0 ? (ev * 100) / bac : 0;

  return {
    ...balance,
    secured: totals.secured,
    consumed,
    consumptionPct,
    progressPct,
    zone: judgeZone(consumptionPct, consumed, progressPct, margins),
  };
}

/**
 * 着地見込み（docs/specs/15-buffer.md 9章）。完了時のバッファ残見込み = 未使用の枠 − max(0, EAC − BAC)。
 * マイナスなら、今の効率のままでは足りない。unused・eac・bac は同じ単位で渡す
 */
export function forecastRemainingAtCompletion(
  unused: number,
  { eac, bac }: Readonly<{ eac: number; bac: number }>
): number {
  return roundHours(unused - Math.max(0, eac - bac));
}

/** 取り崩しの上限の判定。バッファ残以内／残を超えるが未使用の枠以内（警告）／枠を超える（不可） */
export type DrawdownJudgement = 'WITHIN_REMAINING' | 'OVER_REMAINING' | 'OVER_UNUSED';

/**
 * 取り崩す工数が上限に収まるかを判定する（docs/specs/15-buffer.md 7.4）。
 * バッファ残を超えても、未使用の枠の中なら止めない（作業が必要な事実は変わらないため、記録して危険信号を出す）。
 */
export function judgeDrawdown(
  hours: number,
  limits: Pick<BufferBalance, 'unused' | 'remaining'>
): DrawdownJudgement {
  if (hours > limits.unused) return 'OVER_UNUSED';
  return hours > limits.remaining ? 'OVER_REMAINING' : 'WITHIN_REMAINING';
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
