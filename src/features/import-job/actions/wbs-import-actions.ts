"use server";

import { z } from "zod";
import { container } from "@/lib/inversify.config";
import { SYMBOL } from "@/types/symbol";
import type { IWbsSyncApplicationService } from "@/applications/wbs-sync/iwbs-sync-application-service";
import type { ActionResult } from "@/types/action-result";
import type { WbsImportPreviewDto } from "@/types/wbs-import";
import type { WbsSyncMode } from "@/types/wbs-sync-mode";

const previewWbsImportSchema = z.object({
  wbsId: z.number().int().positive(),
  mode: z.enum(["diff", "replace"]),
});

/**
 * ExcelのWBSをインポートすると何が変わるかを返す（DBは変更しない）。
 */
export async function previewWbsImport(
  wbsId: number,
  mode: WbsSyncMode
): Promise<ActionResult<WbsImportPreviewDto>> {
  const parsed = previewWbsImportSchema.safeParse({ wbsId, mode });
  if (!parsed.success) {
    return { success: false, error: "入力値が不正です。" };
  }

  try {
    const service = container.get<IWbsSyncApplicationService>(
      SYMBOL.IWbsSyncApplicationService
    );
    return await service.previewImport(parsed.data.wbsId, parsed.data.mode);
  } catch (error) {
    console.error("WBSのインポートのプレビューの作成に失敗しました:", error);
    return { success: false, error: "プレビューの作成に失敗しました。" };
  }
}
