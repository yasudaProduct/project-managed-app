import type { BufferRiskStatus } from './buffer';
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

export interface WbsImportTaskDto {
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

/** 確定後のインポートで追加できるタスク */
export interface ConfirmedImportAddedTaskDto extends WbsImportAddedTaskDto {
  /** 日付は UTC 0時の ISO 8601 */
  baseline: { startDate: string; endDate: string; manHours: number };
}

/** 確定後のインポートで、削除するかを選ぶタスク（Excelにないもの） */
export interface ConfirmedImportDeletableTaskDto extends WbsImportDeletedTaskDto {
  baselineManHours: number;
}

/** 取り崩しで作ったため、インポートの対象外になるタスク */
export interface ConfirmedImportProtectedTaskDto extends WbsImportChangedTaskDto {
  /** Excelにない */
  isMissing: boolean;
}

/**
 * バッファ計画の確定後の、差分インポートの内容（docs/plans/excel-wbs-import-as-input-aid.md 3章）。
 * 追加と削除は画面で1件ずつ決めるため、件数や工数の合計には含めない
 */
export interface ConfirmedImportChangesDto {
  /** プレビューを開いたときの、バッファ計画の版 */
  planVersion: number;
  initialBacHours: number;
  currentBacHours: number;
  /** 予定工数の合計の、今と、変更だけを反映した後 */
  plannedManHours: WbsImportManHoursDto;
  /** 取り崩しの上限（未使用の枠）と、警告する境目（バッファ残） */
  buffer: { unusedHours: number; remainingHours: number };
  /** 取り崩しの理由に選べるリスクの明細 */
  risks: { id: number; title: string; status: BufferRiskStatus }[];
  /** 取り込む項目が変わらないタスクの件数 */
  unchangedCount: number;
  changed: WbsImportChangedTaskDto[];
  added: ConfirmedImportAddedTaskDto[];
  /** 基準がなく、追加できない行 */
  unaddable: WbsImportTaskDto[];
  deletable: ConfirmedImportDeletableTaskDto[];
  protectedTasks: ConfirmedImportProtectedTaskDto[];
  /** 取り込まない項目（基準・状態・進捗率）に違いがあるタスク */
  ignoredChanges: WbsImportChangedTaskDto[];
  renumberedTasks: WbsImportRenumberedTaskDto[];
  irregularTaskNos: string[];
}

/** ExcelのWBSのインポートのプレビュー */
export interface WbsImportPreviewDto {
  mode: WbsSyncMode;
  /** Excelの行数 */
  recordCount: number;
  /** 取り込めない行。1件でもあればインポートは実行できない */
  validationErrors: { rowNumber: number | null; taskNo: string; message: string }[];
  /** 取り込めない行がある場合は、正しい差分を出せないため null。バッファ計画の確定後も null（confirmedChanges を使う） */
  changes: WbsImportChangesDto | null;
  /** バッファ計画の確定後の差分だけ。取り込めない行がある場合は持たない */
  confirmedChanges?: ConfirmedImportChangesDto;
}
