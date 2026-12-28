/**
 * 計画変更の記録で全レイヤーが共有する区分（docs/specs/15-buffer.md 8章）
 * Prisma の同名 enum と値を一致させる。Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */

/** 理由の区分 */
export const PLAN_CHANGE_CATEGORIES = ['SCOPE_CHANGE', 'REPLAN', 'CORRECTION'] as const;
export type PlanChangeCategory = (typeof PLAN_CHANGE_CATEGORIES)[number];

export const PLAN_CHANGE_CATEGORY_LABELS: Record<PlanChangeCategory, string> = {
  SCOPE_CHANGE: 'スコープ変更',
  REPLAN: '計画の詳細化・組み替え',
  CORRECTION: '入力の誤りの訂正',
};

/** 変更の種類 */
export type PlanChangeItemType = 'ADD' | 'REMOVE' | 'BASELINE_CHANGE';

export const PLAN_CHANGE_ITEM_TYPE_LABELS: Record<PlanChangeItemType, string> = {
  ADD: '追加',
  REMOVE: '削除',
  BASELINE_CHANGE: '基準の変更',
};

/** 出どころ */
export type PlanChangeSource = 'SCREEN' | 'IMPORT';

export const PLAN_CHANGE_SOURCE_LABELS: Record<PlanChangeSource, string> = {
  SCREEN: '画面',
  IMPORT: 'インポート',
};
