import type { WbsSyncMode } from './wbs-sync-mode';

/** ExcelのWBSのインポートで変わり得る項目（baseline: 基準、plan: 予定。どちらも日程と工数） */
export type WbsImportChangedField =
  | 'name'
  | 'phase'
  | 'assignee'
  | 'status'
  | 'progressRate'
  | 'baseline'
  | 'plan';

/**
 * インポートの内容の要約。プレビューと実行の記録で同じ数え方をする。
 * - addedCount: 今のWBSにないタスク（システムで削除したタスクの復活を含む）
 * - changedCount / unchangedCount: タスクNoが同じタスクのうち、値が変わるもの／変わらないもの
 * - deletedCount: Excelにないため削除されるタスク
 */
export interface WbsImportSummary {
  addedCount: number;
  changedCount: number;
  unchangedCount: number;
  deletedCount: number;
}

interface WbsImportTaskDto {
  taskNo: string;
  name: string;
  phaseName: string | null;
  /** 予定工数（時間） */
  plannedManHours: number;
}

export interface WbsImportAddedTaskDto extends WbsImportTaskDto {
  /** システムで削除したタスクが、Excelに残っているため復活する */
  isRevived: boolean;
}

export interface WbsImportChangedTaskDto extends WbsImportTaskDto {
  changedFields: WbsImportChangedField[];
}

export interface WbsImportDeletedTaskDto extends WbsImportTaskDto {
  workRecordHours: number;
  hasDependencies: boolean;
}

/** タスクNoの付け替えの疑い（名前と工程が同じで、タスクNoだけが違う） */
export interface WbsImportRenumberedTaskDto {
  name: string;
  phaseName: string | null;
  deletedTaskNo: string;
  addedTaskNo: string;
}

/** 工数の合計（時間）の、インポートの前と後 */
export interface WbsImportManHoursDto {
  before: number;
  after: number;
}

/** 洗い替えで失われるものの件数 */
export interface WbsImportReplaceImpactDto {
  taskCount: number;
  workRecordCount: number;
  dependencyCount: number;
}

export interface WbsImportChangesDto {
  summary: WbsImportSummary;
  plannedManHours: WbsImportManHoursDto;
  baselineManHours: WbsImportManHoursDto;
  added: WbsImportAddedTaskDto[];
  changed: WbsImportChangedTaskDto[];
  deleted: WbsImportDeletedTaskDto[];
  renumberedTasks: WbsImportRenumberedTaskDto[];
  /** 「工程コード-4桁の連番」の形式から外れるタスクNo（注意だけで、取り込みは止めない） */
  irregularTaskNos: string[];
  /** 洗い替えのときだけ */
  replaceImpact: WbsImportReplaceImpactDto | null;
}

/** ExcelのWBSのインポートのプレビュー */
export interface WbsImportPreviewDto {
  mode: WbsSyncMode;
  /** Excelの行数 */
  recordCount: number;
  /** 取り込めない行。1件でもあればインポートは実行できない */
  validationErrors: { rowNumber: number | null; taskNo: string; message: string }[];
  /** 取り込めない行がある場合は、正しい差分を出せないため null */
  changes: WbsImportChangesDto | null;
}
