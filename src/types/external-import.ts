/** 取り込みの対象 */
export const ImportTargets = {
  SCHEDULE: 'SCHEDULE',
  WORK_RECORD: 'WORK_RECORD',
} as const;

export type ImportTarget = (typeof ImportTargets)[keyof typeof ImportTargets];

export const IMPORT_TARGET_LABELS: Record<ImportTarget, string> = {
  SCHEDULE: 'スケジュール',
  WORK_RECORD: '作業実績',
};

/**
 * 取り込み範囲の対象者。
 * - IN_FILE: ファイルに載っている人だけを置き換える（載っていない人のデータには触れない）
 * - ALL: 全員を置き換える（ファイルが常に全員分であることが前提）
 */
export const ScopeUsersModes = {
  IN_FILE: 'IN_FILE',
  ALL: 'ALL',
} as const;

export type ScopeUsersMode = (typeof ScopeUsersModes)[keyof typeof ScopeUsersModes];

/** 標準形式の項目の型 */
export type StandardFieldType = 'text' | 'date' | 'time' | 'hours';

/** 書式を選べる項目の型 */
export type FormattedFieldType = Exclude<StandardFieldType, 'text'>;

export type FileDelimiter = 'comma' | 'tab';
export type FileEncoding = 'utf8' | 'sjis';

/** ファイルの読み取りの設定 */
export interface ReadOptions {
  delimiter: FileDelimiter;
  encoding: FileEncoding;
  /** 見出しの行の位置（1始まり） */
  headerRow: number;
}

/** 標準形式の1つの項目に入れるもの（元の列か、固定値） */
export type ColumnMapping =
  | { kind: 'column'; column: string; format?: string }
  | { kind: 'constant'; value: string };

/** マッピングの内容（送信元ごと・対象ごとに1つ保存する） */
export interface MappingDefinition {
  readOptions: ReadOptions;
  /** 標準形式の項目のキー → 入れるもの */
  columns: Record<string, ColumnMapping>;
  scopeUsers: ScopeUsersMode;
}

/** 見出しつきの表（ファイルを読み取った結果） */
export interface TabularData {
  columns: string[];
  /** 各行は columns と同じ並び */
  rows: string[][];
  /** 各行の、ファイルの中の行番号（1始まり）。なければ見出しの行から数える */
  lineNumbers?: number[];
}

/** 行の中の1つの値が読めなかったこと */
export interface RowError {
  /** ファイルの中の行番号（1始まり。見出しの行を含めて数える） */
  rowNumber: number;
  field: string;
  fieldLabel: string;
  /** 元の列の名前（固定値の場合はない） */
  column?: string;
  value: string;
  message: string;
}

/** マッピングを当てた1行。values は標準形式の項目のキー → 読めた値（読めなかった・空は ''） */
export interface StandardRecord {
  rowNumber: number;
  values: Record<string, string>;
  errors: RowError[];
}

/** 変換結果の表示用の1つの値 */
export type PreviewCell =
  | { kind: 'ok'; value: string }
  | { kind: 'empty' }
  | { kind: 'unset' }
  | { kind: 'error'; raw: string; message: string };

export interface PreviewRow {
  rowNumber: number;
  cells: Record<string, PreviewCell>;
}

/** 標準形式の項目（画面に渡す形） */
export interface StandardFieldDto {
  key: string;
  label: string;
  required: boolean;
  type: StandardFieldType;
  description: string;
}

/** 書式の選択肢（画面に渡す形） */
export interface ValueFormatDto {
  id: string;
  label: string;
}

/** 取り込み範囲の期間（両端を含む。YYYY-MM-DD） */
export interface ImportPeriod {
  from: string;
  to: string;
}

/** 社内のデータに対応づかなかったキー */
export interface UnmatchedKeyDto {
  key: string;
  rowCount: number;
}

/** 取り込みの計画の要約（プレビューに出す内容） */
export interface ImportPlanSummary {
  /** ファイルの行数（見出しを除く） */
  totalRows: number;
  /** ファイルの中の日付の最小〜最大（取り込みの対象になり得る行だけで数える） */
  fileDateRange: ImportPeriod | null;
  /** 取り込み範囲の期間。取り込める行がなく決められないときは null */
  period: ImportPeriod | null;
  usersMode: ScopeUsersMode;
  /** 置き換えの対象になる、ファイルの中の利用者の数 */
  targetUserCount: number;
  /** 登録する件数 */
  importCount: number;
  /** 範囲の中にあり、置き換えで消える既存の件数 */
  deleteCount: number;
  /** 期間の外のため取り込まない行数 */
  outOfPeriodCount: number;
  /** 利用者が対応づかない行（スケジュールは取り込まない。作業実績は、取り込みを中止する） */
  unmatchedUsers: UnmatchedKeyDto[];
  unmatchedRowCount: number;
  /** 読めない値（先頭の一部） */
  errors: RowError[];
  /** 読めない値のある行数 */
  errorCount: number;
  sampleColumns: { key: string; label: string }[];
  /** 登録する行の先頭の一部 */
  sampleRows: Record<string, string>[];
  canExecute: boolean;
  /** 取り込めない理由 */
  blockReason: string | null;
  /** 作業実績の取り込みだけにある内容 */
  workRecord?: WorkRecordPlanDetail;
}

/** 作業実績の取り込みの計画の、WBS・タスクに関する内容 */
export interface WorkRecordPlanDetail {
  /** 置き換えの対象になる WBS の名前 */
  targetWbsNames: string[];
  /** WBS に対応しないため取り込まない行（キーが空の行は key が ''） */
  unmatchedProjects: UnmatchedKeyDto[];
  unmatchedProjectRowCount: number;
  /** 対象に指定した WBS ではないため取り込まない行数 */
  outOfTargetRowCount: number;
  /** タスクが見つからず、WBS にだけ紐づける行（key は「WBS名 / タスクキー」） */
  unmatchedTasks: UnmatchedKeyDto[];
  unmatchedTaskRowCount: number;
  /** 0時間のため登録しない行数 */
  zeroHourRowCount: number;
}

export interface ImportPreviewDto extends ImportPlanSummary {
  uploadId: string;
  target: ImportTarget;
  sourceId: number | null;
  sourceName: string;
  fileName: string;
  /** 計画の内容のダイジェスト。実行のときに、プレビューから変わっていないことを確かめる */
  digest: string;
}

/** 取り込みの結果（ジョブに残す） */
export interface ImportExecutionResult {
  target: ImportTarget;
  sourceId: number | null;
  sourceName: string;
  fileName: string;
  period: ImportPeriod;
  totalRows: number;
  deletedCount: number;
  createdCount: number;
  outOfPeriodCount: number;
  unmatchedRowCount: number;
  unmatchedUsers: UnmatchedKeyDto[];
  /** 実行したときのマッピングの内容 */
  mapping: MappingDefinition;
  /** 作業実績の取り込みの内訳（作業実績のときだけ） */
  workRecord?: WorkRecordPlanDetail;
}

/** 取り込むときに選ぶ送信元。id が null のものは「標準形式どおり」 */
export interface ImportSourceOptionDto {
  id: number | null;
  name: string;
  description: string | null;
}

/** 取り込みの実行の状況（画面が確認する） */
export interface ImportExecutionStatusDto {
  jobId: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  result: ImportExecutionResult | null;
  errorMessage: string | null;
}

/** 送信元の一覧の1行 */
export interface ImportSourceListItemDto {
  id: number;
  name: string;
  description: string | null;
  /** 当システムが使う送信元（月報のデータベースからの取り込み）。削除できない */
  isBuiltin: boolean;
  /** API トークンを発行した日時と人。発行していなければ null */
  token: { issuedAt: string; issuedByName: string | null } | null;
  mappings: { target: ImportTarget; updatedAt: string; updatedByName: string | null }[];
}

/** マッピングの設定画面に渡す内容 */
export interface MappingEditorDto {
  source: { id: number; name: string };
  target: ImportTarget;
  fields: StandardFieldDto[];
  formats: Record<FormattedFieldType, ValueFormatDto[]>;
  /** 保存済みのマッピング。まだなければ null */
  definition: MappingDefinition | null;
}

/** 見本のファイルを読んだ結果 */
export interface SampleFileDto {
  readOptions: ReadOptions;
  /** 先頭の行だけを持つ表 */
  table: TabularData;
  /** ファイル全体の行数（見出しを除く） */
  totalRows: number;
  /** 列名から推定した、つなぎの候補 */
  suggested: MappingDefinition;
}

/** 設定の途中のマッピングを、見本の行に当てた結果 */
export interface MappingPreviewDto {
  /** 書式を推定して入れたマッピング */
  definition: MappingDefinition;
  rows: PreviewRow[];
  missingRequired: { key: string; label: string }[];
  /** マッピングが使っているが、見本のファイルにない列 */
  missingColumns: string[];
  /** 読めない値のある行数（見本の中で） */
  errorRowCount: number;
  canSave: boolean;
}

/** キーの対応表で扱うキーの種類 */
export const ExternalKeyKinds = {
  USER: 'USER',
  PROJECT: 'PROJECT',
} as const;
export type ExternalKeyKind = (typeof ExternalKeyKinds)[keyof typeof ExternalKeyKinds];

/** キーの対応（外部システムのキー → 社内のデータ） */
export interface ExternalKeyMappingDto {
  id: number;
  kind: ExternalKeyKind;
  externalKey: string;
  internalId: string;
  /** 対応づく先の名前。先がなくなっていれば null */
  internalName: string | null;
  updatedAt: string;
  updatedByName: string | null;
}

/** 対応づける先の候補 */
export interface KeyTargetDto {
  id: string;
  name: string;
}

/** API で受け取ったファイルの処理の結果 */
export type ImportSubmissionResult =
  /** 検証に通り、取り込みのジョブを作った */
  | { status: 'accepted'; jobId: string; preview: ImportPreviewDto }
  /** 検証だけを行った（dryRun）。何も書き込んでいない */
  | { status: 'validated'; preview: ImportPreviewDto }
  /** 取り込めない。何も書き込んでいない。ファイルを読めなかったときは preview が null */
  | { status: 'rejected'; reason: string; preview: ImportPreviewDto | null };

/** 月報のデータベース（MySQL）からの取り込みで使う送信元の印（ImportSource.builtinKey） */
export const GEPPO_MYSQL_SOURCE_KEY = 'GEPPO_MYSQL';
