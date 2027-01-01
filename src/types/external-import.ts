/** 取り込みの対象 */
export const ImportTargets = {
  SCHEDULE: 'SCHEDULE',
  WORK_RECORD: 'WORK_RECORD',
} as const;

export type ImportTarget = (typeof ImportTargets)[keyof typeof ImportTargets];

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
