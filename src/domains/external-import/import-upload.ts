import type { ImportTarget } from '@/types/external-import';

/** 受け取ったファイル。プレビューから実行までの間だけ内容を保管する */
export interface ImportUpload {
  id: string;
  target: ImportTarget;
  /** null は標準形式どおり */
  sourceId: number | null;
  fileName: string;
  /** 取り込みが終わったら null になる */
  content: Uint8Array | null;
  contentHash: string;
  createdBy: string | null;
  createdAt: Date;
  consumedAt: Date | null;
}

/** 実行しなかったファイルを保管しておく日数 */
export const IMPORT_UPLOAD_RETENTION_DAYS = 7;

/** 受け取るファイルの大きさの上限（バイト） */
export const IMPORT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
