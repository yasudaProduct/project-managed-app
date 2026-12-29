import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import WbsImportJobButtons from "@/features/import-job/components/wbs-import-job-buttons";
import type { WbsImportChangesDto, WbsImportPreviewDto } from "@/types/wbs-import";

jest.mock("@/features/import-job/actions/import-job-actions", () => ({ createImportJob: jest.fn() }));
jest.mock("@/features/import-job/actions/wbs-import-actions", () => ({ previewWbsImport: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { createImportJob } from "@/features/import-job/actions/import-job-actions";
import { previewWbsImport } from "@/features/import-job/actions/wbs-import-actions";
import { toast } from "@/hooks/use-toast";

const mockCreate = createImportJob as jest.Mock;
const mockPreview = previewWbsImport as jest.Mock;

// jsdom に無い API（Radix が要求）をスタブ
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
  Element.prototype.hasPointerCapture = jest.fn().mockReturnValue(false);
  Element.prototype.releasePointerCapture = jest.fn();
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const makeChanges = (overrides: Partial<WbsImportChangesDto> = {}): WbsImportChangesDto => ({
  summary: { addedCount: 1, changedCount: 0, unchangedCount: 2, deletedCount: 0 },
  plannedManHours: { before: 100, after: 112.5 },
  baselineManHours: { before: 90, after: 80 },
  added: [{ taskNo: "D1-0004", name: "新しい作業", phaseName: "設計", plannedManHours: 12.5, isRevived: false }],
  changed: [],
  deleted: [],
  renumberedTasks: [],
  irregularTaskNos: [],
  replaceImpact: null,
  ...overrides,
});

const withDeletion = () =>
  makeChanges({
    summary: { addedCount: 0, changedCount: 0, unchangedCount: 1, deletedCount: 2 },
    added: [],
    deleted: [
      { taskNo: "D1-0008", name: "実績のある作業", phaseName: "設計", plannedManHours: 8, workRecordHours: 7.5, hasDependencies: true },
      { taskNo: "D1-0009", name: "やめた作業", phaseName: "設計", plannedManHours: 4, workRecordHours: 0, hasDependencies: false },
    ],
  });

const makePreview = (overrides: Partial<WbsImportPreviewDto> = {}): WbsImportPreviewDto => ({
  mode: "diff",
  recordCount: 3,
  validationErrors: [],
  changes: makeChanges(),
  ...overrides,
});

const openPreview = async (label: "差分" | "洗い替え", preview: WbsImportPreviewDto) => {
  mockPreview.mockResolvedValue({ success: true, data: preview });
  const user = userEvent.setup();
  const onCreated = jest.fn();
  render(<WbsImportJobButtons wbsId={1} wbsName="WBS-A" onCreated={onCreated} />);

  await user.click(screen.getByRole("button", { name: "WBS" }));
  await user.click(await screen.findByRole("menuitem", { name: `WBSをインポート（${label}）` }));
  const dialog = await screen.findByRole("dialog");
  return { user, dialog: within(dialog), onCreated };
};

describe("WbsImportJobButtons - WBSのインポート", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockResolvedValue({ success: true, data: { id: "job-1" } });
  });

  it("メニューを選ぶとプレビューを表示し、確認するまでジョブを作成しない", async () => {
    const { user, dialog, onCreated } = await openPreview("差分", makePreview());

    expect(mockPreview).toHaveBeenCalledWith(1, "diff");
    expect(await dialog.findByText("追加 1件")).toBeInTheDocument();
    expect(dialog.getByText("変更 0件")).toBeInTheDocument();
    expect(dialog.getByText("削除 0件")).toBeInTheDocument();
    expect(dialog.getByText("新しい作業")).toBeInTheDocument();
    expect(dialog.getByText(/予定工数/).closest("div")).toHaveTextContent("100h → 112.5h（+12.5h）");
    expect(dialog.getByText(/基準工数/).closest("div")).toHaveTextContent("90h → 80h（-10h）");
    expect(mockCreate).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("button", { name: "インポートを実行" }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        type: "WBS",
        wbsId: 1,
        options: { syncMode: "diff", confirmedDeletedTaskNos: [] },
      })
    );
    expect(onCreated).toHaveBeenCalledWith("job-1");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("削除がある場合は、作業実績・依存関係のあるタスクを示し、確認のチェックを入れるまで実行できない", async () => {
    const { user, dialog } = await openPreview("差分", makePreview({ changes: withDeletion() }));

    const row = (await dialog.findByText("実績のある作業")).closest("tr")!;
    expect(row).toHaveTextContent("実績 7.5h");
    expect(row).toHaveTextContent("依存関係あり");
    const execute = dialog.getByRole("button", { name: "インポートを実行" });
    expect(execute).toBeDisabled();

    await user.click(dialog.getByRole("checkbox", { name: /2件のタスクを削除する/ }));
    await user.click(execute);

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          options: { syncMode: "diff", confirmedDeletedTaskNos: ["D1-0008", "D1-0009"] },
        })
      )
    );
  });

  it("変更されるタスクは、変わる項目を示す", async () => {
    const { dialog } = await openPreview(
      "差分",
      makePreview({
        changes: makeChanges({
          summary: { addedCount: 0, changedCount: 1, unchangedCount: 0, deletedCount: 0 },
          added: [],
          changed: [
            { taskNo: "D1-0001", name: "設計書作成", phaseName: "設計", plannedManHours: 10, changedFields: ["baseline", "plan", "progressRate"] },
          ],
        }),
      })
    );

    expect((await dialog.findByText("設計書作成")).closest("tr")).toHaveTextContent("基準、予定、進捗率");
  });

  it("タスクNoの付け替えの疑い・形式から外れるタスクNo・復活するタスクを注意として示す", async () => {
    const { dialog } = await openPreview(
      "差分",
      makePreview({
        changes: makeChanges({
          added: [{ taskNo: "D1-10", name: "設計書作成", phaseName: "設計", plannedManHours: 1, isRevived: true }],
          renumberedTasks: [{ name: "設計書作成", phaseName: "設計", deletedTaskNo: "D1-0001", addedTaskNo: "D1-10" }],
          irregularTaskNos: ["D1-10"],
        }),
      })
    );

    expect(await dialog.findByText(/D1-0001 → D1-10/)).toBeInTheDocument();
    expect(dialog.getByText(/工程コード-4桁の連番/)).toBeInTheDocument();
    expect(dialog.getByText("削除済みから復活")).toBeInTheDocument();
  });

  it("洗い替えでは失われるものを示し、確認のチェックを入れるまで実行できない", async () => {
    const { user, dialog } = await openPreview(
      "洗い替え",
      makePreview({
        mode: "replace",
        changes: makeChanges({ replaceImpact: { taskCount: 30, workRecordCount: 120, dependencyCount: 4 } }),
      })
    );

    expect(mockPreview).toHaveBeenCalledWith(1, "replace");
    expect(await dialog.findByText(/30件のタスクをすべて削除して作り直します/)).toBeInTheDocument();
    expect(dialog.getByText(/依存関係（4件）/)).toBeInTheDocument();
    expect(dialog.getByText(/作業実績（120件）/)).toBeInTheDocument();
    expect(dialog.getByText(/進捗スナップショット/)).toBeInTheDocument();
    const execute = dialog.getByRole("button", { name: "洗い替えを実行" });
    expect(execute).toBeDisabled();

    await user.click(dialog.getByRole("checkbox", { name: /失われるもの/ }));
    await user.click(execute);

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ options: { syncMode: "replace", confirmedDeletedTaskNos: [] } })
      )
    );
  });

  it("取り込めない行がある場合は、行番号と理由を示し、実行できない", async () => {
    const { dialog } = await openPreview(
      "差分",
      makePreview({
        validationErrors: [{ rowNumber: 5, taskNo: "D1-0002", message: "担当者「田中」が見つかりません" }],
        changes: null,
      })
    );

    expect(await dialog.findByText("担当者「田中」が見つかりません")).toBeInTheDocument();
    expect(dialog.getByText("5")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "インポートを実行" })).toBeDisabled();
  });

  it("プレビューを作れない場合はエラーを示し、ダイアログを閉じる", async () => {
    mockPreview.mockResolvedValue({ success: false, error: "Excel側のデータが見つかりません" });
    const user = userEvent.setup();
    render(<WbsImportJobButtons wbsId={1} wbsName="WBS-A" />);

    await user.click(screen.getByRole("button", { name: "WBS" }));
    await user.click(await screen.findByRole("menuitem", { name: "WBSをインポート（差分）" }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive", description: "Excel側のデータが見つかりません" })
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("メニューが閉じ終わる前にプレビューが失敗しても、続けて画面を操作できる", async () => {
    // jsdom ではアニメーションが無く、メニューがすぐに消えるため、閉じるアニメーションの途中の状態を作る
    const style = document.createElement("style");
    style.textContent = '[role="menu"][data-state="closed"] { animation-name: exit; }';
    document.head.append(style);
    mockPreview.mockResolvedValue({ success: false, error: "Excel側のデータが見つかりません" });
    const user = userEvent.setup();
    render(<WbsImportJobButtons wbsId={1} wbsName="WBS-A" />);

    await user.click(screen.getByRole("button", { name: "WBS" }));
    await user.click(await screen.findByRole("menuitem", { name: "WBSをインポート（差分）" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const closingMenu = screen.getByRole("menu", { hidden: true });
    expect(closingMenu).toHaveAttribute("data-state", "closed");
    fireEvent(closingMenu, Object.assign(new Event("animationend", { bubbles: true }), { animationName: "exit" }));
    style.remove();

    expect(screen.queryByRole("menu", { hidden: true })).not.toBeInTheDocument();
    expect(document.body).not.toHaveStyle({ pointerEvents: "none" });
  });

  it("ジョブを作成できない場合はエラーを示し、プレビューを開いたままにする", async () => {
    mockCreate.mockResolvedValue({ success: false, error: "入力値が不正です。" });
    const { user, dialog } = await openPreview("差分", makePreview());

    await user.click(await dialog.findByRole("button", { name: "インポートを実行" }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }))
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
