import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import WbsImportJobButtons from "@/components/wbs/wbs-import-job-buttons";
import type { ConfirmedImportChangesDto } from "@/types/wbs-import";

// ダイアログと選択欄では Radix の focus-scope の版が異なり、jsdom ではフォーカスを奪い合って止まらなくなる。
// 選択欄の側（直下の版）だけ、フォーカスを閉じ込めない部品に置き換える
jest.mock("@radix-ui/react-focus-scope", () => {
  const { Slot } = jest.requireActual("@radix-ui/react-slot");
  return { FocusScope: ({ children }: { children: ReactNode }) => <Slot>{children}</Slot> };
});
jest.mock("@/app/import-jobs/actions", () => ({ createImportJob: jest.fn() }));
jest.mock("@/app/wbs/[id]/actions/wbs-import-actions", () => ({ previewWbsImport: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));

import { createImportJob } from "@/app/import-jobs/actions";
import { previewWbsImport } from "@/app/wbs/[id]/actions/wbs-import-actions";

const mockCreate = createImportJob as jest.Mock;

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

/** バッファ計画の確定後の、差分インポートのプレビュー（docs/plans/excel-wbs-import-as-input-aid.md 3章） */
describe("WBSのインポート - バッファ計画の確定後", () => {
  const task = (taskNo: string, name: string, plannedManHours: number) => ({ taskNo, name, phaseName: "設計", plannedManHours });
  const baseline = (manHours: number) => ({
    startDate: "2026-10-05T00:00:00.000Z",
    endDate: "2026-10-09T00:00:00.000Z",
    manHours,
  });
  const makeChanges = (overrides: Partial<ConfirmedImportChangesDto> = {}): ConfirmedImportChangesDto => ({
    planVersion: 4,
    initialBacHours: 500,
    currentBacHours: 540,
    plannedManHours: { before: 560, after: 580 },
    buffer: { unusedHours: 90, remainingHours: 55 },
    risks: [{ id: 2, title: "外部API仕様の確定遅れ", status: "OPEN" }],
    unchangedCount: 3,
    changed: [{ ...task("D1-0001", "画面設計", 420), changedFields: ["plan"] }],
    added: [
      { ...task("D1-0003", "帳票A", 60), isRevived: false, baseline: baseline(60) },
      { ...task("D1-0004", "データ移行", 30), isRevived: false, baseline: baseline(30.5) },
    ],
    unaddable: [],
    deletable: [{ ...task("D1-0002", "帳票", 65), baselineManHours: 60, workRecordHours: 8, hasDependencies: true }],
    protectedTasks: [],
    ignoredChanges: [],
    renumberedTasks: [],
    irregularTaskNos: [],
    ...overrides,
  });
  const changesOnly = { added: [], deletable: [] };

  const open = async (overrides: Partial<ConfirmedImportChangesDto> = {}) => {
    (previewWbsImport as jest.Mock).mockResolvedValue({
      success: true,
      data: { mode: "diff", recordCount: 6, validationErrors: [], changes: null, confirmedChanges: makeChanges(overrides) },
    });
    const user = userEvent.setup();
    render(<WbsImportJobButtons wbsId={1} wbsName="WBS-A" />);
    await user.click(screen.getByRole("button", { name: "WBS" }));
    await user.click(await screen.findByRole("menuitem", { name: "WBSをインポート（差分）" }));
    const dialog = within(await screen.findByRole("dialog"));
    const execute = await dialog.findByRole("button", { name: "インポートを実行" });
    const additionOf = (taskNo: string) => within(dialog.getByRole("group", { name: new RegExp(taskNo) }));
    return { user, dialog, execute, additionOf };
  };
  const figure = (dialog: Awaited<ReturnType<typeof open>>["dialog"], label: string) =>
    dialog.getByText(label).closest("div");
  const submitted = () => mockCreate.mock.calls[0][0].options;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCreate.mockResolvedValue({ success: true, data: { id: "job-1" } });
  });

  it("変更だけなら、理由を尋ねずに取り込める。取り込まない項目があることを示す", async () => {
    const { user, dialog, execute } = await open(changesOnly);

    expect(dialog.getByText(/基準・状態・進捗率・実績日は取り込みません/)).toBeInTheDocument();
    expect(dialog.getByText("画面設計").closest("tr")).toHaveTextContent("予定");
    expect(figure(dialog, "予定工数")).toHaveTextContent("560h → 580h（+20h）");
    expect(figure(dialog, "当初BACとの差")).toHaveTextContent("+40h → +40h");
    expect(dialog.queryByRole("radiogroup", { name: "区分" })).not.toBeInTheDocument();

    await user.click(execute);

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toEqual({
      type: "WBS",
      wbsId: 1,
      options: {
        syncMode: "diff",
        confirmedDeletedTaskNos: [],
        decision: { planVersion: 4, additions: [], planChange: null, acceptsShortage: false },
      },
    });
  });

  it("Excelにないタスクは、選んだものだけを削除する（既定では削除しない）", async () => {
    const { user, dialog, execute } = await open({ added: [] });

    const row = dialog.getByText("帳票").closest("tr")!;
    expect(row).toHaveTextContent("実績 8h");
    expect(row).toHaveTextContent("依存関係あり");
    const checkbox = dialog.getByRole("checkbox", { name: "D1-0002を削除する" });
    expect(checkbox).not.toBeChecked();
    expect(dialog.getByText("削除 0件")).toBeInTheDocument();

    await user.click(checkbox);

    expect(dialog.getByText("削除 1件")).toBeInTheDocument();
    expect(figure(dialog, "予定工数")).toHaveTextContent("560h → 515h（-45h）");
    expect(figure(dialog, "BAC")).toHaveTextContent("540h → 480h（-60h）");
    expect(figure(dialog, "当初BACとの差")).toHaveTextContent("+40h → -20h");
    // 実績のあるタスクを削除すると、実績が超過として残る
    expect(dialog.getByText(/実績は残り、超過として計上されます/)).toBeInTheDocument();

    // 削除するなら、計画変更の理由が必要になる
    await user.click(execute);
    expect(await dialog.findByText("区分を選択してください")).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("radio", { name: /入力の誤りの訂正/ }));
    await user.type(dialog.getByRole("textbox", { name: "説明" }), "重複していた");
    await user.click(execute);

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(submitted()).toMatchObject({
      confirmedDeletedTaskNos: ["D1-0002"],
      decision: { planChange: { category: "CORRECTION", approval: null, description: "重複していた" } },
    });
  });

  it("追加するタスクは、計画変更・取り崩し・追加しない、から1件ずつ選んで登録する", async () => {
    const { user, dialog, execute, additionOf } = await open({
      added: [...makeChanges().added, { ...task("D1-0005", "やめた作業", 8), isRevived: true, baseline: baseline(8) }],
    });
    expect(dialog.getByText("追加 3件")).toBeInTheDocument();
    expect(additionOf("D1-0003").getByRole("radio", { name: "計画変更として追加" })).toBeChecked();
    expect(dialog.getByRole("group", { name: /D1-0003/ })).toHaveTextContent("2026/10/05 〜 2026/10/09、60h");
    expect(dialog.getByRole("group", { name: /D1-0005/ })).toHaveTextContent("削除済みから復活");

    await user.click(additionOf("D1-0005").getByRole("radio", { name: "追加しない" }));
    await user.click(additionOf("D1-0004").getByRole("radio", { name: "バッファの取り崩しとして追加" }));
    await user.click(additionOf("D1-0004").getByRole("radio", { name: "リスクの発生" }));
    fireEvent.keyDown(additionOf("D1-0004").getByRole("combobox", { name: "発生したリスク" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "外部API仕様の確定遅れ" }));
    await user.type(additionOf("D1-0004").getByRole("textbox", { name: "理由" }), "移行元の仕様が変わった");
    expect(dialog.getByText("追加 2件")).toBeInTheDocument();
    expect(figure(dialog, "BAC")).toHaveTextContent("540h → 630.5h（+90.5h）");

    await user.click(dialog.getByRole("radio", { name: /スコープ変更/ }));
    // 増えた範囲のバッファは、取り込んだ後に足す
    expect(dialog.getByText(/バッファ計画の画面から追加できます/)).toBeInTheDocument();
    await user.click(dialog.getByRole("radio", { name: "有償" }));
    await user.type(dialog.getByRole("textbox", { name: "承認者" }), "部門長");
    await user.type(dialog.getByLabelText("承認日"), "2026/10/15");
    await user.type(dialog.getByRole("textbox", { name: "説明" }), "帳票の追加");
    await user.click(execute);

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(submitted()).toEqual({
      syncMode: "diff",
      confirmedDeletedTaskNos: [],
      decision: {
        planVersion: 4,
        additions: [
          { taskNo: "D1-0003", manHours: 60, handling: "PLAN_CHANGE" },
          {
            taskNo: "D1-0004",
            manHours: 30.5,
            handling: "DRAWDOWN",
            cause: { type: "RISK_OCCURRENCE", itemId: 2 },
            reason: "移行元の仕様が変わった",
          },
          { taskNo: "D1-0005", manHours: 8, handling: "SKIP" },
        ],
        planChange: {
          category: "SCOPE_CHANGE",
          approval: { isPaid: true, approver: "部門長", approvedOn: "2026-10-15T00:00:00.000Z" },
          description: "帳票の追加",
        },
        acceptsShortage: false,
      },
    });
  });

  it("実行してから失敗しないように、計画変更のルールを画面でも確かめる", async () => {
    const { user, dialog, execute } = await open();
    await user.type(dialog.getByRole("textbox", { name: "説明" }), "帳票の見直し");

    // 追加 60h ＋ 30.5h
    await user.click(dialog.getByRole("radio", { name: /計画の詳細化・組み替え/ }));
    await user.click(execute);
    expect(await dialog.findByText(/増減の合計が0hのときだけ登録できます（現在 \+90.5h）/)).toBeInTheDocument();

    await user.click(dialog.getByRole("radio", { name: /入力の誤りの訂正/ }));
    await user.click(execute);
    expect(await dialog.findByText(/入力の誤りの訂正では、タスクを追加できません/)).toBeInTheDocument();

    await user.click(dialog.getByRole("radio", { name: /スコープ変更/ }));
    await user.click(dialog.getByRole("radio", { name: "無償" }));
    await user.type(dialog.getByRole("textbox", { name: "承認者" }), "部門長");
    await user.type(dialog.getByLabelText("承認日"), "2999/01/01");
    await user.click(execute);
    expect(await dialog.findByText("承認日は、登録日以前の日付にしてください")).toBeInTheDocument();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("取り崩しの合計がバッファ残を超えるときは確認を求め、未使用の枠を超えるときは取り込めない", async () => {
    const { user, dialog, execute, additionOf } = await open({
      deletable: [],
      buffer: { unusedHours: 90, remainingHours: 55 },
    });
    const drawDown = async (taskNo: string) => {
      await user.click(additionOf(taskNo).getByRole("radio", { name: "バッファの取り崩しとして追加" }));
      await user.click(additionOf(taskNo).getByRole("radio", { name: "計画漏れ" }));
      await user.type(additionOf(taskNo).getByRole("textbox", { name: "理由" }), "漏れていた");
    };

    await drawDown("D1-0003");
    await drawDown("D1-0004");
    expect(dialog.getByText(/取り崩しの合計（90.5h）が、未使用の枠（90h）を超えています/)).toBeInTheDocument();
    await user.click(execute);
    expect(mockCreate).not.toHaveBeenCalled();

    await user.click(additionOf("D1-0004").getByRole("radio", { name: "追加しない" }));
    await user.click(execute);
    expect(await dialog.findByText("バッファ残を超えることを確認してください")).toBeInTheDocument();

    await user.click(dialog.getByRole("checkbox", { name: "バッファ残を超えることを確認しました" }));
    await user.click(execute);
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(submitted().decision).toMatchObject({ planChange: null, acceptsShortage: true });
  });

  it("基準工数が0hのタスクは、取り崩しとして追加できない", async () => {
    const { additionOf } = await open({
      added: [{ ...task("D1-0003", "マイルストーン", 0), isRevived: false, baseline: baseline(0) }],
    });

    expect(additionOf("D1-0003").getByRole("radio", { name: /取り崩しとして追加/ })).toBeDisabled();
  });

  it("対象外になる取り崩しのタスク・追加できない行・取り込まない項目に違いがあるタスクを示す", async () => {
    const { dialog } = await open({
      unaddable: [task("D1-0007", "基準のない作業", 8)],
      protectedTasks: [
        { ...task("D1-0008", "作り直し", 20), changedFields: ["name", "plan"], isMissing: false },
        { ...task("D1-0009", "調査", 10), changedFields: [], isMissing: true },
      ],
      ignoredChanges: [{ ...task("D1-0001", "基準が違う作業", 40), changedFields: ["baseline", "progressRate"] }],
      renumberedTasks: [{ name: "帳票", phaseName: "設計", deletedTaskNo: "D1-0002", addedTaskNo: "D1-0003" }],
      irregularTaskNos: ["X-1"],
    });

    expect(dialog.getByRole("heading", { name: "基準がなく、追加できない行" })).toBeInTheDocument();
    expect(dialog.getByText("基準のない作業")).toBeInTheDocument();
    expect(dialog.getByText("作り直し").closest("tr")).toHaveTextContent("タスク名、予定");
    expect(dialog.getByText("調査").closest("tr")).toHaveTextContent("Excelにない");
    expect(dialog.getByText("基準が違う作業").closest("tr")).toHaveTextContent("基準、進捗率");
    expect(dialog.getByText(/タスクNoを付け替えた可能性があります/)).toBeInTheDocument();
    expect(dialog.getByText(/形式から外れるタスクNoが1件あります/)).toBeInTheDocument();
  });

  it("取り込むものがなければ、実行できない", async () => {
    const { execute } = await open({ ...changesOnly, changed: [] });

    expect(execute).toBeDisabled();
  });
});
