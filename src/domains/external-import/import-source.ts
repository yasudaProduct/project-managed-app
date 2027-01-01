/** 送信元（データを渡してくる外部システム） */
export interface ImportSource {
  id: number;
  name: string;
  description: string | null;
  /** 当システムが使う送信元の印。利用者が作った送信元は null */
  builtinKey: string | null;
}

/** 月報のデータベース（MySQL）からの取り込みで使う送信元 */
export const GEPPO_MYSQL_SOURCE_KEY = 'GEPPO_MYSQL';

/** 送信元を選ばずに取り込むとき（標準形式どおりのファイル）の表示名 */
export const STANDARD_FORMAT_SOURCE_NAME = '標準形式どおり';
