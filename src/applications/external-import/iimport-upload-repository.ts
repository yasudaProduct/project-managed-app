import type { ImportUpload } from '@/domains/external-import/import-upload';
import type { ImportTarget } from '@/types/external-import';

export interface IImportUploadRepository {
  create(input: {
    target: ImportTarget;
    sourceId: number | null;
    fileName: string;
    content: Uint8Array;
    contentHash: string;
    createdBy: string | null;
  }): Promise<ImportUpload>;
  findById(id: string): Promise<ImportUpload | null>;
  /** 取り込みが終わったことを記録し、内容を消す（ファイル名などの記録は残す） */
  markConsumed(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** 指定の日時より前に受け取り、実行されなかったものを消す */
  deleteUnconsumedBefore(before: Date): Promise<number>;
}
