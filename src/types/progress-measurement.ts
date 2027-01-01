/**
 * 進捗率測定方式
 * EVMやスケジュール管理で使用する進捗率の計算方法を定義
 */

/**
 * Prisma の ProgressMeasurementMethod enum と値を一致させた独立 union 型。
 * Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */
export type ProgressMeasurementMethod = 'ZERO_HUNDRED' | 'FIFTY_FIFTY' | 'SELF_REPORTED';

/**
 * 進捗測定方式のラベル
 */
export const PROGRESS_MEASUREMENT_METHOD_LABELS: Record<ProgressMeasurementMethod, string> = {
  ZERO_HUNDRED: '0/100法',
  FIFTY_FIFTY: '50/50法',
  SELF_REPORTED: '自己申告進捗率',
};

/**
 * 進捗測定方式の説明
 */
export const PROGRESS_MEASUREMENT_METHOD_DESCRIPTIONS: Record<ProgressMeasurementMethod, string> = {
  ZERO_HUNDRED: '完了=100%、未完了=0%。確実な成果のみ評価します。EVMの保守的な進捗管理に適しています。',
  FIFTY_FIFTY: '着手=50%、完了=100%。着手時に半分の価値を認めます。EVMのバランス型進捗管理に適しています。',
  SELF_REPORTED: 'タスクの進捗率フィールド（0-100%）を使用。詳細な進捗管理が可能です。最も柔軟な方式です。',
};
