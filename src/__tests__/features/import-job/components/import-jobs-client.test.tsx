import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import ImportJobsClient from "@/features/import-job/components/import-jobs-client";
import type { ImportJobDto } from "@/types/import-job";

jest.mock("@/features/import-job/actions/import-job-actions", () => ({
  getImportJobs: jest.fn(),
  executeImportJob: jest.fn(),
  cancelImportJob: jest.fn(),
}));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { getImportJobs } from "@/features/import-job/actions/import-job-actions";

const makeJob = (overrides: Partial<ImportJobDto> = {}): ImportJobDto => ({
  id: "job-1",
  type: "WBS",
  status: "COMPLETED",
  totalRecords: 0,
  processedRecords: 0,
  successCount: 0,
  errorCount: 0,
  createdAt: "2026-12-27T00:00:00.000Z",
  wbsId: 1,
  wbsName: "WBS-A",
  executorName: "山田太郎",
  syncMode: "replace",
  result: { recordCount: 5, addedCount: 2, changedCount: 1, unchangedCount: 2, deletedCount: 3 },
  ...overrides,
});

/** インポートの実行の記録（実行日時・実行者・モード・内容の要約） */
describe("ImportJobsClient", () => {
  const renderJobs = async (jobs: ImportJobDto[]) => {
    (getImportJobs as jest.Mock).mockResolvedValue(jobs);
    render(<ImportJobsClient />);
    await screen.findAllByText("WBS-A"); // 読み込みが終わるまで待つ
    return screen.getAllByRole("row");
  };

  it("WBSのインポートは、実行者・モード・追加/変更/削除の件数を一覧に表示する", async () => {
    const [header, row] = await renderJobs([makeJob()]);

    expect(header).toHaveTextContent("実行者");
    expect(row).toHaveTextContent("山田太郎");
    expect(row).toHaveTextContent("WBS（洗い替え）");
    expect(row).toHaveTextContent("追加 2件・変更 1件・削除 3件");
  });

  it("実行者が分からないジョブ（定期実行・未ログイン）は「—」、月報は「月報」と表示する", async () => {
    const [, row] = await renderJobs([
      makeJob({ type: "GEPPO", executorName: null, syncMode: null, result: { successCount: 10 }, totalRecords: 10, processedRecords: 10, successCount: 10 }),
    ]);

    expect(row).toHaveTextContent("—");
    expect(row).toHaveTextContent("月報");
    expect(row).toHaveTextContent("10/10");
  });

  it("件数の記録がない以前のジョブでも、一覧と結果を表示できる", async () => {
    const [, row] = await renderJobs([
      makeJob({ syncMode: "diff", result: { recordCount: 5, addedCount: 1, updatedCount: 4, deletedCount: 0 } }),
    ]);
    expect(row).toHaveTextContent("WBS（差分）");

    await userEvent.setup().click(screen.getByText("完了", { selector: "div,span" }));

    expect(screen.getByText("更新: 4")).toBeInTheDocument();
  });
});
