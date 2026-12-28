import type { SyncResult } from '@/domains/sync/excel-wbs';
import type { WbsImportPreviewDto } from '@/types/wbs-import';
import type { WbsSyncMode } from '@/types/wbs-sync-mode';

export interface WbsImportOptions {
  /**
   * プレビューで確認した、Excelにないため削除されるタスクのタスクNo。
   * ここにない削除が実行時に見つかった場合は、何も取り込まずに失敗を返す
   */
  confirmedDeletedTaskNos?: string[];
}

export type WbsImportPreviewResult =
  | { success: true; data: WbsImportPreviewDto }
  | { success: false; error: string };

/** ExcelのWBSのインポート（docs/plans/excel-wbs-import-as-input-aid.md） */
export interface IWbsSyncApplicationService {
  /** インポートで何が変わるかを返す（DBは変更しない） */
  previewImport(wbsId: number, mode: WbsSyncMode): Promise<WbsImportPreviewResult>;
  /** 洗い替え（全タスクの削除＋再作成）。事前検証で原子性を担保し単一txで適用する。 */
  replaceAll(wbsId: number, options?: WbsImportOptions): Promise<SyncResult>;
  /** 差分（taskNo upsert＋revive＋soft-delete）。事前検証で原子性を担保し単一txで適用する。 */
  syncDiff(wbsId: number, options?: WbsImportOptions): Promise<SyncResult>;
}
