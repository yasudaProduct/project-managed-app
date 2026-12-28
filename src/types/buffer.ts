/**
 * バッファ計画で全レイヤーが共有する区分（docs/specs/15-buffer.md 15章）
 * Prisma の同名 enum と値を一致させる。Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */

/** 計画の状態（計画中／確定済み） */
export type BufferPlanStatus = 'PLANNING' | 'CONFIRMED';

/** 明細の種別（リスク／比率） */
export type BufferItemType = 'RISK' | 'RATIO';

/** 発生確率の段階（高／中／低） */
export const BUFFER_PROBABILITY_LEVELS = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type BufferProbabilityLevel = (typeof BUFFER_PROBABILITY_LEVELS)[number];

/** 発生確率の段階ごとの値(%)。システム全体で1つだけ持つ */
export type BufferProbabilityPcts = Readonly<Record<BufferProbabilityLevel, number>>;

export const DEFAULT_BUFFER_PROBABILITY_PCTS: BufferProbabilityPcts = { HIGH: 70, MEDIUM: 40, LOW: 10 };

/** 台帳の種類 */
export type BufferLedgerEntryType =
  | 'CONFIRM' // 確定
  | 'CONFIRM_CANCEL' // 確定の取り消し
  | 'ADDITION' // 追加
  | 'DRAWDOWN' // 取り崩し
  | 'DRAWDOWN_CANCEL' // 取り崩しの取り消し
  | 'RELEASE'; // 解放
