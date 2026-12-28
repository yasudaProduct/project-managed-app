/**
 * バッファ計画で全レイヤーが共有する区分（docs/specs/15-buffer.md 15章）
 * Prisma の同名 enum と値を一致させる。Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */

/** 計画の状態（計画中／確定済み） */
export type BufferPlanStatus = 'PLANNING' | 'CONFIRMED';

/** 明細の種別（リスク／比率） */
export type BufferItemType = 'RISK' | 'RATIO';

export const BUFFER_ITEM_TYPE_LABELS: Record<BufferItemType, string> = { RISK: 'リスク', RATIO: '比率' };

/** 明細の出どころ（確定時の明細か、確定後の「追加」で加えた明細か） */
export type BufferItemOrigin = 'INITIAL' | 'ADDITION';

/** リスクの明細の状態 */
export const BUFFER_RISK_STATUSES = ['OPEN', 'OCCURRED', 'CLOSED'] as const;
export type BufferRiskStatus = (typeof BUFFER_RISK_STATUSES)[number];

export const BUFFER_RISK_STATUS_LABELS: Record<BufferRiskStatus, string> = {
  OPEN: '未発生',
  OCCURRED: '発生',
  CLOSED: 'クローズ',
};

/** 発生確率の段階（高／中／低） */
export const BUFFER_PROBABILITY_LEVELS = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type BufferProbabilityLevel = (typeof BUFFER_PROBABILITY_LEVELS)[number];

export const BUFFER_PROBABILITY_LEVEL_LABELS: Record<BufferProbabilityLevel, string> = {
  HIGH: '高',
  MEDIUM: '中',
  LOW: '低',
};

/** 発生確率の段階ごとの値(%)。システム全体で1つだけ持つ */
export type BufferProbabilityPcts = Readonly<Record<BufferProbabilityLevel, number>>;

export const DEFAULT_BUFFER_PROBABILITY_PCTS: BufferProbabilityPcts = { HIGH: 70, MEDIUM: 40, LOW: 10 };

/** 台帳の種類 */
export type BufferLedgerEntryType =
  | 'CONFIRM'
  | 'CONFIRM_CANCEL'
  | 'ADDITION'
  | 'DRAWDOWN'
  | 'DRAWDOWN_CANCEL'
  | 'RELEASE';

export const BUFFER_LEDGER_ENTRY_TYPE_LABELS: Record<BufferLedgerEntryType, string> = {
  CONFIRM: '確定',
  CONFIRM_CANCEL: '確定の取り消し',
  ADDITION: '追加',
  DRAWDOWN: '取り崩し',
  DRAWDOWN_CANCEL: '取り崩しの取り消し',
  RELEASE: '解放',
};

/** 取り崩しの理由の区分 */
export const BUFFER_DRAWDOWN_CAUSES = ['RISK_OCCURRENCE', 'OMISSION'] as const;
export type BufferDrawdownCause = (typeof BUFFER_DRAWDOWN_CAUSES)[number];

export const BUFFER_DRAWDOWN_CAUSE_LABELS: Record<BufferDrawdownCause, string> = {
  RISK_OCCURRENCE: 'リスクの発生',
  OMISSION: '計画漏れ',
};

/** 取り崩しを取り消すときの、作ったタスクの扱い（削除／計画変更の記録に付け替えて残す） */
export type BufferDrawnTaskHandling = 'DELETE' | 'RECLASSIFY';

/** 解放した工数の行き先。管理予備を持たないため、今は見込み利益の上方修正だけ */
export type BufferReleaseDestination = 'PROFIT_FORECAST';

export const BUFFER_RELEASE_DESTINATION_LABELS: Record<BufferReleaseDestination, string> = {
  PROFIT_FORECAST: '見込み利益の上方修正',
};
