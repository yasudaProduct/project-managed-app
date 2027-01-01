import type { ReadOptions, TabularData } from '@/types/external-import';

/** 区切り文字つきのテキスト（CSV / TSV）を、見出しつきの表として読む */
export interface ITabularFileParser {
  /** 読めないファイル（文字コードの不一致、見出しがない など）は例外にする */
  parse(content: Uint8Array, options: ReadOptions): TabularData;
}
