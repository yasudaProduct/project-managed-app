import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { PlanChangeTaskDto } from "@/applications/plan-change/plan-change-dto";

jest.mock("@/features/plan-change/actions/plan-change-actions", () => ({ registerPlanChange: jest.fn() }));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));

import { registerPlanChange } from "@/features/plan-change/actions/plan-change-actions";
import { PlanChangeForm } from "@/features/plan-change/components/plan-change-form";
import { toast } from "@/hooks/use-toast";

// jsdom に無い API（Radix・cmdk が要求）をスタブ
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

const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
const task = (
  taskId: number,
  taskNo: string,
  name: string,
  manHours: number,
  overrides: Partial<PlanChangeTaskDto> = {}
): PlanChangeTaskDto => ({
  taskId,
  taskNo,
  name,
  phaseName: "設計",
  baseline: { startDate: iso("2026-10-05"), endDate: iso("2026-10-09"), manHours },
  isStarted: false,
  isDrawnDown: false,
  ...overrides,
});

/** 計画変更の登録画面（docs/specs/15-buffer.md 8章） */
describe("PlanChangeForm", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (registerPlanChange as jest.Mock).mockResolvedValue({ success: true, data: { id: 31 } });
    render(
      <PlanChangeForm
        wbsId={3}
        planVersion={4}
        tasks={[
          task(1, "D1-0001", "画面設計", 40),
          task(2, "D1-0002", "帳票設計", 60, { isStarted: true }),
          task(3, "D1-0003", "連携処理の作り直し", 80, { isDrawnDown: true }),
        ]}
        phases={[
          { id: 10, name: "設計" },
          { id: 20, name: "実装" },
        ]}
        assignees={[{ id: 5, name: "担当 五郎" }]}
      />
    );
  });

  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const chooseCategory = (name: string) => fireEvent.click(screen.getByRole("radio", { name: new RegExp(`^${name}`) }));
  const input = (label: string, value: string, scope: Pick<typeof screen, "getByLabelText"> = screen) =>
    fireEvent.change(scope.getByLabelText(label), { target: { value } });
  /** 追加した順に数えた、タスク1件分の入力欄 */
  const item = (index: number) => within(screen.getAllByRole("group", { name: /^変更\d+/ })[index]);
  const select = (scope: ReturnType<typeof item>, label: string, option: string) => {
    fireEvent.keyDown(scope.getByRole("combobox", { name: label }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: option }));
  };
  const pickTask = (scope: ReturnType<typeof item>, name: RegExp) => {
    fireEvent.click(scope.getByRole("combobox", { name: "タスク" }));
    fireEvent.click(screen.getByRole("option", { name }));
  };
  const fillNewTask = (index: number, name: string, manHours: string) => {
    input("タスク名", name, item(index));
    select(item(index), "工程", "実装");
    input("基準開始日", "2026/10/12", item(index));
    input("基準終了日", "2026/10/16", item(index));
    input("基準工数（h）", manHours, item(index));
  };
  const submit = async () => {
    await act(async () => click("登録する"));
  };
  const submitted = () => (registerPlanChange as jest.Mock).mock.calls[0];

  const fillScopeChange = (description: string) => {
    chooseCategory("スコープ変更");
    fireEvent.click(screen.getByRole("radio", { name: "無償" }));
    input("承認者", "部門長");
    input("承認日", "2026/10/15");
    input("説明", description);
  };

  it("スコープ変更として、追加するタスクと承認を登録する。工数が増えたら、続けてバッファを追加できる", async () => {
    fillScopeChange("帳票の出力を追加する");
    click("タスクを追加");
    fillNewTask(0, "帳票の実装", "30.5");
    select(item(0), "担当者", "担当 五郎");
    expect(screen.getByText("増減の合計").parentElement).toHaveTextContent("+30.5h");
    await submit();

    expect(submitted()).toEqual([
      3,
      {
        planVersion: 4,
        category: "SCOPE_CHANGE",
        approval: { isPaid: false, approver: "部門長", approvedOn: iso("2026-10-15") },
        description: "帳票の出力を追加する",
        items: [
          {
            type: "ADD",
            name: "帳票の実装",
            phaseId: 20,
            assigneeId: 5,
            baseline: { startDate: iso("2026-10-12"), endDate: iso("2026-10-16"), manHours: 30.5 },
          },
        ],
      },
    ]);
    expect(toast).toHaveBeenCalledWith({ title: "計画変更を登録しました" });
    expect(screen.getByRole("alertdialog")).toHaveTextContent("BAC が30.5h増えました");
    expect(mockPush).not.toHaveBeenCalled();

    click("バッファを追加する");
    expect(mockPush.mock.calls).toEqual([["/wbs/3/buffer?scopeChangeId=31"]]);
  });

  it("バッファをあとで追加するときは、一覧に戻る", async () => {
    fillScopeChange("帳票の出力を追加する");
    click("タスクを追加");
    fillNewTask(0, "帳票の実装", "30");
    await submit();
    click("あとで");

    expect(mockPush.mock.calls).toEqual([["/wbs/3/plan-changes"]]);
  });

  it("工数が増えていなければ、バッファの追加を促さずに一覧へ戻る", async () => {
    fillScopeChange("画面を減らす");
    click("タスクを削除");
    pickTask(item(0), /D1-0001/);
    await submit();

    await waitFor(() => expect(mockPush.mock.calls).toEqual([["/wbs/3/plan-changes"]]));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("取り崩しで作ったタスクは、削除にも基準の変更にも選べない", () => {
    chooseCategory("スコープ変更");
    for (const type of ["タスクを削除", "基準を変更"]) {
      click(type);
      fireEvent.click(item(0).getByRole("combobox", { name: "タスク" }));
      expect(screen.getByRole("option", { name: /D1-0003.*取り崩しで作成/ })).toHaveAttribute("aria-disabled", "true");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      click("変更1を取り除く");
    }
  });

  it("組み替えでは、増減の合計が0hになるまで、差を知らせる", async () => {
    chooseCategory("計画の詳細化・組み替え");
    expect(screen.queryByLabelText("承認者")).not.toBeInTheDocument();
    input("説明", "画面設計を分割");
    click("タスクを削除");
    pickTask(item(0), /D1-0001/);
    click("タスクを追加");
    fillNewTask(1, "画面設計A", "25");
    expect(screen.getByText("増減の合計").parentElement).toHaveTextContent("-15h");
    expect(screen.getByText("組み替えは、合計が0hのときだけ登録できます。")).toBeInTheDocument();

    input("基準工数（h）", "40", item(1));
    expect(screen.queryByText("組み替えは、合計が0hのときだけ登録できます。")).not.toBeInTheDocument();
    await submit();

    expect(submitted()[1]).toMatchObject({
      category: "REPLAN",
      approval: null,
      items: [
        { type: "REMOVE", taskId: 1 },
        { type: "ADD", name: "画面設計A", phaseId: 20, assigneeId: null },
      ],
    });
  });

  it("訂正では、基準の変更に今の値が入り、変えた値で登録する。追加はできない", async () => {
    chooseCategory("入力の誤りの訂正");
    expect(screen.getByRole("button", { name: "タスクを追加" })).toBeDisabled();
    input("説明", "入力の誤り");
    click("基準を変更");
    pickTask(item(0), /D1-0001/);
    expect(item(0).getByLabelText("基準開始日")).toHaveValue("2026/10/05");
    expect(item(0).getByLabelText("基準終了日")).toHaveValue("2026/10/09");
    expect(item(0).getByLabelText("基準工数（h）")).toHaveValue(40);
    input("基準工数（h）", "35", item(0));
    expect(screen.getByText("増減の合計").parentElement).toHaveTextContent("-5h");
    await submit();

    expect(submitted()[1]).toMatchObject({
      category: "CORRECTION",
      approval: null,
      items: [
        {
          type: "BASELINE_CHANGE",
          taskId: 1,
          baseline: { startDate: iso("2026-10-05"), endDate: iso("2026-10-09"), manHours: 35 },
        },
      ],
    });
  });

  it("着手済みのタスクは、基準の変更では選べず、削除では実績が残ることを知らせる", () => {
    chooseCategory("スコープ変更");
    click("基準を変更");
    fireEvent.click(item(0).getByRole("combobox", { name: "タスク" }));
    expect(screen.getByRole("option", { name: /D1-0002.*着手済み/ })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    click("変更1を取り除く");
    click("タスクを削除");
    pickTask(item(0), /D1-0002/);
    expect(item(0).getByText(/実績は残り、超過として計上されます/)).toBeInTheDocument();
  });

  it("ほかの変更で選んだタスクは、選べない", () => {
    chooseCategory("スコープ変更");
    click("タスクを削除");
    pickTask(item(0), /D1-0001/);
    click("タスクを削除");
    fireEvent.click(item(1).getByRole("combobox", { name: "タスク" }));

    expect(screen.queryByRole("option", { name: /D1-0001/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: /D1-0002/ })).toBeInTheDocument();
  });

  it("入力が足りなければ、理由を示して登録しない", async () => {
    await submit();
    expect(screen.getByText("区分を選択してください")).toBeInTheDocument();

    chooseCategory("スコープ変更");
    await submit();
    for (const message of [
      "有償か無償かを選択してください",
      "承認者を入力してください",
      "承認日を正しく入力してください",
      "説明を入力してください",
      "変更するタスクがありません",
    ]) {
      expect(screen.getByText(message)).toBeInTheDocument();
    }

    click("タスクを追加");
    click("基準を変更");
    await submit();
    for (const message of [
      "タスク名を入力してください",
      "工程を選択してください",
      "基準開始日を正しく入力してください",
      "基準工数は0以上の数値で入力してください",
    ]) {
      expect(item(0).getByText(message)).toBeInTheDocument();
    }
    expect(item(1).getByText("タスクを選択してください")).toBeInTheDocument();
    expect(registerPlanChange).not.toHaveBeenCalled();
  });

  it("登録できなかったときは、理由を知らせて入力を残す", async () => {
    (registerPlanChange as jest.Mock).mockResolvedValue({ success: false, error: "画面を開いた後に計画が変わりました。" });
    chooseCategory("入力の誤りの訂正");
    input("説明", "重複の削除");
    click("タスクを削除");
    pickTask(item(0), /D1-0001/);
    await submit();

    expect(toast).toHaveBeenCalledWith({
      title: "エラー",
      description: "画面を開いた後に計画が変わりました。",
      variant: "destructive",
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByLabelText("説明")).toHaveValue("重複の削除");
  });
});
