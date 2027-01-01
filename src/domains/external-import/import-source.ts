/** 送信元（データを渡してくる外部システム） */
export interface ImportSource {
  id: number;
  name: string;
  description: string | null;
}

/** 送信元を選ばずに取り込むとき（標準形式どおりのファイル）の表示名 */
export const STANDARD_FORMAT_SOURCE_NAME = '標準形式どおり';
