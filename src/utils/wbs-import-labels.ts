import type { WbsSyncMode } from "@/types/wbs-sync-mode";

/** ExcelのWBSのインポートのモードの表示名 */
export const WBS_IMPORT_MODE_LABELS: Record<WbsSyncMode, string> = {
  diff: "差分",
  replace: "洗い替え",
};
