import type { SyncResult } from '@/domains/wbs-sync/excel-wbs';
import type { WbsImportPreviewDto } from '@/types/wbs-import';
import type { WbsSyncMode } from '@/types/wbs-sync-mode';
import type { WbsImportDecision } from './wbs-import-decision';

export interface WbsImportOptions {
  /**
   * プレビューで確認した、Excelにないため削除されるタスクのタスクNo。
   * ここにない削除が実行時に見つかった場合は、何も取り込まずに失敗を返す。
   * バッファ計画の確定後は、削除すると選んだタスクのタスクNo（ここにないタスクは削除しない）
   */
  confirmedDeletedTaskNos?: string[];
  /** バッファ計画の確定後の差分について、プレビューで決めた内容。確定前は指定しない */
  decision?: WbsImportDecision;
  /** 実行者のユーザーID。確定後の差分では、計画変更と取り崩しの登録者になる */
  executedBy?: string;
}

export type WbsImportPreviewResult =
  | { success: true; data: WbsImportPreviewDto }
  | { success: false; error: string };

/** ExcelのWBSのインポート（docs/plans/excel-wbs-import-as-input-aid.md） */
export interface IWbsSyncApplicationService {
  /** インポートで何が変わるかを返す（DBは変更しない） */
  previewImport(wbsId: number, mode: WbsSyncMode): Promise<WbsImportPreviewResult>;
  /** 洗い替え（全タスクの削除＋再作成）。事前検証で原子性を担保し単一txで適用する。バッファ計画の確定後は受け付けない。 */
  replaceAll(wbsId: number, options?: WbsImportOptions): Promise<SyncResult>;
  /**
   * 差分（taskNo upsert＋revive＋soft-delete）。事前検証で原子性を担保し単一txで適用する。
   * バッファ計画の確定後は、確定後のルール（IConfirmedWbsImportService）で取り込む。
   */
  syncDiff(wbsId: number, options?: WbsImportOptions): Promise<SyncResult>;
}
