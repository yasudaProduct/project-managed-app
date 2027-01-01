/**
 * 月別・担当者別集計の計算方式を表す列挙型
 */
export enum AllocationCalculationMode {
  /**
   * 月を跨ぐタスクを考慮した営業日案分ロジック
   * タスクの期間に基づいて営業日数に応じて工数を配分する
   */
  BUSINESS_DAY_ALLOCATION = 'BUSINESS_DAY_ALLOCATION',

  /**
   * 開始日基準ロジック
   * タスクの予定開始日の月に全工数を計上する（月を跨がない従来ロジック）
   */
  START_DATE_BASED = 'START_DATE_BASED',
}
