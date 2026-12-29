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

jest.mock("@/lib/get-current-user-id", () => ({
  getCurrentUserId: jest.fn(),
}));

import { createImportJob, executeImportJob, getImportJobs } from "@/features/import-job/actions/import-job-actions";
import { container } from "@/lib/inversify.config";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import { ImportJob } from "@/domains/import-job/import-job";
import { SYMBOL } from "@/types/symbol";

describe("import-jobs actions", () => {
  const mockImportJobService = {
    getJob: jest.fn(),
    startJob: jest.fn(),
    executeJobAsync: jest.fn(),
    createJob: jest.fn(),
    getAllJobs: jest.fn(),
  };
  const mockWbsService = { getWbsById: jest.fn() };
  const mockUserService = { getAllUsers: jest.fn() };

  beforeEach(() => {
    (container.get as jest.Mock).mockReset();
    (container.get as jest.Mock).mockImplementation((symbol: symbol) => {
      if (symbol === SYMBOL.IWbsApplicationService) return mockWbsService;
      if (symbol === SYMBOL.IUserApplicationService) return mockUserService;
      return mockImportJobService;
    });
    mockImportJobService.createJob.mockReset();
    mockImportJobService.createJob.mockImplementation(async (options) =>
      Object.assign(ImportJob.create(options), { id: "job-1" })
    );
    (getCurrentUserId as jest.Mock).mockReset();
    (getCurrentUserId as jest.Mock).mockResolvedValue("user-1");
    mockImportJobService.getJob.mockReset();
    mockImportJobService.startJob.mockReset();
    mockImportJobService.executeJobAsync.mockReset();
    mockImportJobService.getJob.mockResolvedValue(
      Object.assign(ImportJob.create({ type: "WBS", wbsId: 1, options: {} }), { id: "job-1" })
    );
  });

  describe("createImportJob", () => {
    const wbsInput = {
      type: "WBS" as const,
      wbsId: 1,
      options: { syncMode: "diff" as const, confirmedDeletedTaskNos: ["D1-0009"] },
    };

    it("WBSのインポートは、モード・確認した削除・実行者を記録してジョブを作成する", async () => {
      const result = await createImportJob(wbsInput);

      expect(result).toEqual({ success: true, data: { id: "job-1" } });
      expect(mockImportJobService.createJob).toHaveBeenCalledWith({ ...wbsInput, createdBy: "user-1" });
    });

    it("月報のインポートも実行者を記録する", async () => {
      const input = { type: "GEPPO" as const, targetProjectIds: ["WBS-A"], targetMonth: "2026-12", options: {} };

      await createImportJob(input);

      expect(mockImportJobService.createJob).toHaveBeenCalledWith({ ...input, createdBy: "user-1" });
    });

    it("ログインしていない場合は、実行者なしでジョブを作成する", async () => {
      (getCurrentUserId as jest.Mock).mockResolvedValue(null);

      const result = await createImportJob(wbsInput);

      expect(result.success).toBe(true);
      expect(mockImportJobService.createJob.mock.calls[0][0].createdBy).toBeUndefined();
    });

    describe("バッファ計画の確定後のWBSのインポート", () => {
      const decision = {
        planVersion: 4,
        additions: [
          { taskNo: "D1-0004", manHours: 40, handling: "PLAN_CHANGE" as const },
          {
            taskNo: "D1-0005",
            manHours: 30.5,
            handling: "DRAWDOWN" as const,
            cause: { type: "RISK_OCCURRENCE" as const, itemId: 2 },
            reason: "作り直しが必要になった",
          },
          { taskNo: "D1-0006", manHours: 8, handling: "SKIP" as const },
        ],
        planChange: {
          category: "SCOPE_CHANGE" as const,
          approval: { isPaid: true, approver: "部門長", approvedOn: "2026-10-15T00:00:00.000Z" },
          description: "帳票の追加",
        },
        acceptsShortage: false,
      };
      const input = { ...wbsInput, options: { ...wbsInput.options, decision } };

      it("プレビューで決めた内容も記録してジョブを作成する", async () => {
        const result = await createImportJob(input);

        expect(result.success).toBe(true);
        expect(mockImportJobService.createJob).toHaveBeenCalledWith({ ...input, createdBy: "user-1" });
      });

      it("計画変更や取り崩しの登録者を残せないため、ログインしていなければ受け付けない", async () => {
        (getCurrentUserId as jest.Mock).mockResolvedValue(null);

        await expect(createImportJob(input)).resolves.toEqual({ success: false, error: "ログインが必要です" });
        expect(mockImportJobService.createJob).not.toHaveBeenCalled();
      });

      it.each([
        ["計画の版がない", { ...decision, planVersion: undefined }],
        ["追加の扱いが不正", { ...decision, additions: [{ taskNo: "D1-0004", manHours: 40, handling: "ADD" }] }],
        ["取り崩しの理由がない", { ...decision, additions: [{ ...decision.additions[1], reason: " " }] }],
        ["計画変更の説明がない", { ...decision, planChange: { ...decision.planChange, description: "" } }],
      ])("内容が不正な場合（%s）は受け付けない", async (_, invalid) => {
        const result = await createImportJob({ ...input, options: { ...input.options, decision: invalid as typeof decision } });

        expect(result.success).toBe(false);
        expect(mockImportJobService.createJob).not.toHaveBeenCalled();
      });

      it("洗い替えには指定できない", async () => {
        const result = await createImportJob({ ...input, options: { ...input.options, syncMode: "replace" } });

        expect(result.success).toBe(false);
      });
    });

    it.each([
      ["種別が不正", { type: "UNKNOWN" }],
      ["WBSの指定がない", { ...wbsInput, wbsId: undefined }],
      ["モードが不正", { ...wbsInput, options: { ...wbsInput.options, syncMode: "full" } }],
      ["プレビューで確認した削除の指定がない", { ...wbsInput, options: { syncMode: "diff" } }],
      ["対象月の形式が不正", { type: "GEPPO", targetMonth: "2026-13", options: {} }],
    ])("入力が不正な場合（%s）はエラーを返し、ジョブを作成しない", async (_, input) => {
      const result = await createImportJob(input as unknown as typeof wbsInput);

      expect(result).toEqual({ success: false, error: "入力値が不正です。" });
      expect(mockImportJobService.createJob).not.toHaveBeenCalled();
    });
  });

  describe("getImportJobs", () => {
    it("実行者の名前と、WBSのインポートのモードを返す", async () => {
      mockWbsService.getWbsById.mockResolvedValue({ id: 1, name: "WBS-A" });
      mockUserService.getAllUsers.mockResolvedValue([{ id: "user-1", name: "山田太郎", displayName: "山田" }]);
      mockImportJobService.getAllJobs.mockResolvedValue([
        Object.assign(
          ImportJob.create({ type: "WBS", wbsId: 1, options: { syncMode: "replace" }, createdBy: "user-1" }),
          { id: "job-2" }
        ),
        Object.assign(ImportJob.create({ type: "GEPPO", targetProjectIds: ["WBS-A"], options: {} }), { id: "job-1" }),
      ]);

      const jobs = await getImportJobs();

      expect(jobs.map(({ id, wbsName, executorName, syncMode }) => ({ id, wbsName, executorName, syncMode }))).toEqual([
        { id: "job-2", wbsName: "WBS-A", executorName: "山田太郎", syncMode: "replace" },
        { id: "job-1", wbsName: "WBS-A", executorName: null, syncMode: null },
      ]);
    });
  });

  describe("executeImportJob", () => {
    it("ジョブを開始できた場合はバックグラウンド実行を起動する", async () => {
      mockImportJobService.startJob.mockResolvedValue("STARTED");

      const result = await executeImportJob("job-1");

      expect(result).toEqual({ success: true, data: { isQueued: false } });
      expect(mockImportJobService.executeJobAsync).toHaveBeenCalledWith("job-1");
    });

    it("他のジョブが実行中の場合は実行待ちとして返し、完了後の順番実行に任せる", async () => {
      mockImportJobService.startJob.mockResolvedValue("BUSY");

      const result = await executeImportJob("job-1");

      expect(result).toEqual({ success: true, data: { isQueued: true } });
      expect(mockImportJobService.executeJobAsync).not.toHaveBeenCalled();
    });

    it("cron 等が先に開始していた場合はエラーを返し、二重に実行しない", async () => {
      mockImportJobService.startJob.mockResolvedValue("NOT_PENDING");

      const result = await executeImportJob("job-1");

      expect(result).toEqual({ success: false, error: "ジョブは保留中ではありません" });
      expect(mockImportJobService.executeJobAsync).not.toHaveBeenCalled();
    });

    it("ジョブが存在しない場合はエラーを返す", async () => {
      mockImportJobService.getJob.mockResolvedValue(null);

      const result = await executeImportJob("missing");

      expect(result).toEqual({ success: false, error: "ジョブが見つかりません" });
      expect(mockImportJobService.startJob).not.toHaveBeenCalled();
    });
  });
});
