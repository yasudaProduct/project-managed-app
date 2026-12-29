/**
 * @jest-environment node
 */

// Prismaモジュールをモック化（インポート前にモックする必要がある）
jest.mock("@/lib/prisma/prisma", () => ({
  __esModule: true,
  default: {},
}));

// DIコンテナのモック
jest.mock("@/lib/inversify.config", () => ({
  container: {
    get: jest.fn(),
  },
}));

import { previewWbsImport } from "@/features/import-job/actions/wbs-import-actions";
import { container } from "@/lib/inversify.config";
import type { WbsSyncMode } from "@/types/wbs-sync-mode";

describe("previewWbsImport", () => {
  const mockWbsSyncService = { previewImport: jest.fn() };

  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockWbsSyncService.previewImport.mockReset();
    (container.get as jest.Mock).mockReturnValue(mockWbsSyncService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("プレビューの内容を返す", async () => {
    const data = { mode: "replace", recordCount: 1, validationErrors: [], changes: null };
    mockWbsSyncService.previewImport.mockResolvedValue({ success: true, data });

    await expect(previewWbsImport(1, "replace")).resolves.toEqual({ success: true, data });
    expect(mockWbsSyncService.previewImport).toHaveBeenCalledWith(1, "replace");
  });

  it("サービスのエラーをそのまま返す", async () => {
    mockWbsSyncService.previewImport.mockResolvedValue({ success: false, error: "WBSが見つかりません" });

    await expect(previewWbsImport(1, "diff")).resolves.toEqual({ success: false, error: "WBSが見つかりません" });
  });

  it("予期しない障害は、内容を出さずに失敗として返す", async () => {
    mockWbsSyncService.previewImport.mockRejectedValue(new Error("DB接続断"));

    await expect(previewWbsImport(1, "diff")).resolves.toEqual({
      success: false,
      error: "プレビューの作成に失敗しました。",
    });
  });

  it.each([
    ["wbsId が不正", 0, "diff"],
    ["モードが不正", 1, "full"],
  ])("入力が不正な場合（%s）はエラーを返す", async (_, wbsId, mode) => {
    await expect(previewWbsImport(wbsId, mode as WbsSyncMode)).resolves.toEqual({
      success: false,
      error: "入力値が不正です。",
    });
    expect(mockWbsSyncService.previewImport).not.toHaveBeenCalled();
  });
});
