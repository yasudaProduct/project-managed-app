import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import type { BufferPlanDto } from "@/applications/buffer/buffer-plan-dto";

jest.mock("@/features/buffer/actions/buffer-actions", () => ({}));
jest.mock("@/features/buffer/actions/buffer-operation-actions", () => ({
  addBuffer: jest.fn(),
  drawDownBuffer: jest.fn(),
  cancelBufferDrawdown: jest.fn(),
  releaseBuffer: jest.fn(),
  reviewBufferRisk: jest.fn(),
}));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));
const mockRouter = { replace: jest.fn(), refresh: jest.fn() };
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter }));

import {
  addBuffer,
  cancelBufferDrawdown,
  drawDownBuffer,
  releaseBuffer,
  reviewBufferRisk,
} from "@/features/buffer/actions/buffer-operation-actions";
import { BufferPlanContent } from "@/features/buffer/components/buffer-plan-content";
import { toast } from "@/hooks/use-toast";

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

const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
const entry = (id: number, ymd: string, hours: number, reason: string | null) => ({
  id,
  entryDate: iso(ymd),
  hours,
  amount: hours * 6000,
  reason,
  decidedBy: "山田PM",
});

/** 当初 170h（比率 100h ＋ リスク 70h）に、スコープ変更の分 20h を追加し、80h を取り崩し、10h を解放した状態 */
const plan: BufferPlanDto = {
  status: "CONFIRMED",
  items: [
    {
      id: 1,
      type: "RATIO",
      title: "見積もりのブレ",
      phaseId: null,
      phaseName: null,
      targetHours: 1000,
      ratioPct: 10,
      ratioReason: "過去の実績",
      releaseCondition: null,
      securedHours: 100,
      origin: "INITIAL",
      scopeChangeId: null,
    },
    {
      id: 2,
      type: "RISK",
      title: "外部API仕様の確定遅れ",
      riskDescription: "仕様が決まらず作り直しになる",
      impactHours: 100,
      impactBreakdown: "作り直し 100h",
      probabilityLevel: "HIGH",
      probabilityPct: 70,
      probabilityReason: "前回も遅れた",
      releaseCondition: "外部API仕様の確定",
      securedHours: 70,
      origin: "INITIAL",
      status: "OPEN",
      currentProbabilityLevel: "MEDIUM",
      currentProbabilityPct: 45,
    },
    {
      id: 3,
      type: "RATIO",
      title: "帳票の見積もりのブレ",
      phaseId: null,
      phaseName: null,
      targetHours: 200,
      ratioPct: 10,
      ratioReason: "当初と同じ",
      releaseCondition: null,
      securedHours: 20,
      origin: "ADDITION",
      scopeChangeId: 31,
    },
  ],
  securedHours: 190,
  bacHours: 1280,
  confirmation: { initialBacHours: 1000, initialBacAmount: 5800000, hourlyRate: 6000, rateMethod: "AVERAGE_RATE" },
  canCancelConfirmation: false,
  history: [
    { ...entry(50, "2026-10-01", 170, null), type: "CONFIRM" },
    {
      ...entry(51, "2026-10-10", 80, "仕様が変わった"),
      type: "DRAWDOWN",
      cause: "RISK_OCCURRENCE",
      itemTitle: "外部API仕様の確定遅れ",
      taskNo: "D2-0009",
      taskName: "連携処理の作り直し",
      isCanceled: false,
    },
    {
      ...entry(52, "2026-10-11", 15, "移行の作業が漏れていた"),
      type: "DRAWDOWN",
      cause: "OMISSION",
      itemTitle: null,
      taskNo: "D2-0010",
      taskName: "データ移行",
      isCanceled: true,
    },
    {
      ...entry(53, "2026-10-12", 15, "範囲外の作業だった"),
      type: "DRAWDOWN_CANCEL",
      canceledEntryId: 52,
      taskHandling: "RECLASSIFY",
    },
    {
      ...entry(54, "2026-10-16", 20, "帳票の追加に伴う決裁の変更"),
      type: "ADDITION",
      itemTitle: "帳票の見積もりのブレ",
      approver: "部門長",
      approvedOn: iso("2026-10-15"),
    },
    {
      ...entry(55, "2026-10-17", 10, "設計が終わった"),
      type: "RELEASE",
      itemTitle: "見積もりのブレ",
      destination: "PROFIT_FORECAST",
    },
  ],
  probabilityPcts: { HIGH: 80, MEDIUM: 40, LOW: 10 },
};

const operations: BufferOperationsDto = {
  planVersion: 9,
  balance: {
    securedHours: 190,
    drawnHours: 80,
    releasedHours: 10,
    unusedHours: 100,
    overrunHours: 35,
    remainingHours: 65,
  },
  reserve: { requiredHours: 114, differenceHours: -49 },
  items: [
    { itemId: 1, releasedHours: 10, requiredHours: 54, releasableHours: 90 },
    { itemId: 2, releasedHours: 0, requiredHours: 45, releasableHours: 70 },
    { itemId: 3, releasedHours: 0, requiredHours: 15, releasableHours: 20 },
  ],
  scopeChanges: [
    { id: 32, changedOn: iso("2026-10-18"), description: "監査ログの追加", deltaHours: 30, hasBuffer: false },
    { id: 31, changedOn: iso("2026-10-15"), description: "帳票の追加", deltaHours: 200, hasBuffer: true },
  ],
  phases: [
    { id: 10, name: "設計" },
    { id: 20, name: "製造" },
  ],
  assignees: [{ id: 5, name: "担当 五郎" }],
};

/** 確定後のバッファの操作（docs/specs/15-buffer.md 7章） */
describe("BufferPlanContent の確定後の操作", () => {
  const renderContent = (overrides: Partial<Parameters<typeof BufferPlanContent>[0]> = {}) =>
    render(
      <BufferPlanContent
        wbsId={3}
        wbsName="基幹刷新"
        plan={plan}
        operations={operations}
        initialScopeChangeId={null}
        phases={operations.phases}
        confirmationEnabled
        {...overrides}
      />
    );
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
  const input = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const select = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: option }));
  };
  const submit = async (name: string) => {
    await act(async () => click(name));
  };
  const sentBy = (action: unknown) => (action as jest.Mock).mock.calls;
  const expectClosed = () => expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  beforeEach(() => {
    jest.clearAllMocks();
    for (const action of [addBuffer, drawDownBuffer, cancelBufferDrawdown, releaseBuffer, reviewBufferRisk]) {
      (action as jest.Mock).mockResolvedValue({ success: true, data: undefined });
    }
  });

  describe("表示", () => {
    const valueOf = (term: string) => screen.getByText(term, { selector: "dt" }).nextElementSibling;

    it("バッファの量と、リザーブ分析（残っている予備と残っているリスクの差）を示す", () => {
      renderContent();

      expect(valueOf("確保量")).toHaveTextContent("190h");
      expect(valueOf("取り崩し累計")).toHaveTextContent("80h");
      expect(valueOf("解放累計")).toHaveTextContent("10h");
      expect(valueOf("未使用の枠")).toHaveTextContent("100h");
      expect(valueOf("現在の超過")).toHaveTextContent("35h");
      expect(valueOf("バッファ残")).toHaveTextContent("65h");
      expect(valueOf("残っているリスク")).toHaveTextContent("114h");
      expect(valueOf("差（予備 − リスク）")).toHaveTextContent("-49h");
    });

    it("明細ごとに、確保量・解放済み・現在の必要量と、状態や出どころを示す", () => {
      renderContent();
      const row = (name: RegExp) => screen.getByRole("row", { name });

      const risk = row(/作り直し 100h/);
      expect(risk).toHaveTextContent("未発生");
      expect(risk).toHaveTextContent("高 70% × 100h"); // 確保量の算定は、登録時の発生確率のまま
      expect(risk).toHaveTextContent("45h中 45% × 100h"); // 現在の必要量は、見直した発生確率
      expect(row(/^比率 見積もりのブレ/)).toHaveTextContent("100h10h54h");
      const added = row(/帳票の見積もりのブレ 追加/);
      expect(added).toHaveTextContent("スコープ変更で増えた範囲 200h × 10%");
    });

    it("発生・クローズしたリスクは、状態を示し、現在の発生確率は示さない", () => {
      const [ratio, risk, added] = plan.items;
      renderContent({ plan: { ...plan, items: [ratio, { ...risk, status: "CLOSED" } as typeof risk, added] } });

      const row = screen.getByRole("row", { name: /作り直し 100h/ });
      expect(row).toHaveTextContent("クローズ");
      expect(row).not.toHaveTextContent("中 45%");
    });

    it("履歴に、種類ごとの内容を示す", () => {
      renderContent();
      const row = (name: RegExp) => screen.getByRole("row", { name });

      expect(row(/仕様が変わった/)).toHaveTextContent(
        "D2-0009 連携処理の作り直しリスクの発生：外部API仕様の確定遅れ"
      );
      expect(row(/移行の作業が漏れていた/)).toHaveTextContent("D2-0010 データ移行計画漏れ取り消し済み");
      expect(row(/範囲外の作業だった/)).toHaveTextContent("2026/10/11 の取り崩し（D2-0010 データ移行）スコープ変更として残した");
      expect(row(/帳票の追加に伴う決裁の変更/)).toHaveTextContent("帳票の見積もりのブレ承認：部門長（2026/10/15）");
      expect(row(/設計が終わった/)).toHaveTextContent("見積もりのブレ見込み利益の上方修正");
    });

    it("計画中は、確定後の操作を出さない", () => {
      renderContent({ plan: { ...plan, status: "PLANNING", confirmation: null, history: [] }, operations: null });

      expect(screen.queryByText("バッファ残")).not.toBeInTheDocument();
      for (const name of ["取り崩す", "バッファを追加", /を解放/, /を見直す/]) {
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      }
    });
  });

  describe("取り崩し", () => {
    const fill = (hours: string) => {
      input("理由", "作り直しが必要になった");
      input("タスク名", "連携処理の再テスト");
      select("工程", "製造");
      input("予定開始日", "2026/10/26");
      input("予定終了日", "2026/10/30");
      input("工数（h）", hours);
    };
    const shortage = "バッファ残を超えることを確認しました";

    it("発生したリスクを選び、これから行う作業のタスクを作る", async () => {
      renderContent();
      click("取り崩す");
      expect(screen.getByRole("dialog")).toHaveTextContent("すでに起きた超過の穴埋めには使いません");
      choose("リスクの発生");
      select("発生したリスク", "外部API仕様の確定遅れ");
      fill("40.5");
      select("担当者", "担当 五郎");
      await submit("取り崩しを登録");

      expect(sentBy(drawDownBuffer)).toEqual([
        [
          3,
          {
            planVersion: 9,
            hours: 40.5,
            cause: { type: "RISK_OCCURRENCE", itemId: 2 },
            reason: "作り直しが必要になった",
            task: {
              name: "連携処理の再テスト",
              phaseId: 20,
              assigneeId: 5,
              startDate: iso("2026-10-26"),
              endDate: iso("2026-10-30"),
            },
            acceptsShortage: false,
          },
        ],
      ]);
      expect(toast).toHaveBeenCalledWith({ title: "バッファを取り崩し、タスクを作りました" });
      expectClosed();
    });

    it("計画漏れでは、リスクを選ばない。担当者は未割当でよい", async () => {
      renderContent();
      click("取り崩す");
      choose("計画漏れ");
      expect(screen.queryByRole("combobox", { name: "発生したリスク" })).not.toBeInTheDocument();
      fill("10");
      await submit("取り崩しを登録");

      expect(sentBy(drawDownBuffer)[0][1]).toMatchObject({ cause: { type: "OMISSION" }, task: { assigneeId: null } });
    });

    it("バッファ残を超えるときは、エスカレーションを促し、確認してから登録する", async () => {
      renderContent();
      click("取り崩す");
      choose("計画漏れ");
      fill("65");
      expect(screen.queryByRole("checkbox", { name: shortage })).not.toBeInTheDocument();

      input("工数（h）", "70");
      expect(screen.getByText(/上位者へのエスカレーションを検討してください/)).toBeInTheDocument();
      await submit("取り崩しを登録");
      expect(screen.getByText("バッファ残を超えることを確認してください")).toBeInTheDocument();
      expect(drawDownBuffer).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("checkbox", { name: shortage }));
      await submit("取り崩しを登録");
      expect(sentBy(drawDownBuffer)[0][1]).toMatchObject({ hours: 70, acceptsShortage: true });
    });

    it("未使用の枠を超えるときは、登録できない", async () => {
      renderContent();
      click("取り崩す");
      choose("計画漏れ");
      fill("101");
      await submit("取り崩しを登録");

      expect(screen.getByText(/未使用の枠（100h）を超えるため、取り崩せません/)).toBeInTheDocument();
      expect(drawDownBuffer).not.toHaveBeenCalled();
    });

    it("登録できなかったら、入力を残して最新の量を読み直す（実績の取り込みなどで上限が変わっている場合）", async () => {
      (drawDownBuffer as jest.Mock).mockResolvedValue({ success: false, error: "バッファ残（5h）を超えています。" });
      renderContent();
      click("取り崩す");
      choose("計画漏れ");
      fill("10");
      await submit("取り崩しを登録");

      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "バッファ残（5h）を超えています。", variant: "destructive" })
      );
      expect(mockRouter.refresh).toHaveBeenCalled();
      expect(screen.getByLabelText("タスク名")).toHaveValue("連携処理の再テスト");
    });

    it("入力が足りなければ、項目ごとに理由を示す", async () => {
      renderContent();
      click("取り崩す");
      await submit("取り崩しを登録");
      expect(screen.getByText("理由の区分を選択してください")).toBeInTheDocument();

      choose("リスクの発生");
      await submit("取り崩しを登録");
      for (const message of [
        "発生したリスクを選択してください",
        "理由を入力してください",
        "タスク名を入力してください",
        "工程を選択してください",
        "予定開始日を正しく入力してください",
        "予定終了日を正しく入力してください",
        "工数は0より大きい数値で入力してください",
      ]) {
        expect(screen.getByText(message)).toBeInTheDocument();
      }
      expect(drawDownBuffer).not.toHaveBeenCalled();
    });
  });

  describe("取り崩しの取り消し", () => {
    it("取り消していない取り崩しだけを、作ったタスクを削除して取り消せる", async () => {
      renderContent();
      expect(screen.queryByRole("button", { name: "D2-0010の取り崩しを取り消す" })).not.toBeInTheDocument();
      click("D2-0009の取り崩しを取り消す");
      expect(screen.getByRole("dialog")).toHaveTextContent("D2-0009 連携処理の作り直し（80h）");
      input("取り消しの理由", "作業が不要になった");
      choose(/^タスクを削除する/);
      expect(screen.queryByLabelText("承認者")).not.toBeInTheDocument();
      await submit("取り消す");

      expect(sentBy(cancelBufferDrawdown)).toEqual([
        [3, { planVersion: 9, drawdownEntryId: 51, reason: "作業が不要になった", task: { handling: "DELETE" } }],
      ]);
      expectClosed();
    });

    it("タスクを残すときは、スコープ変更の承認を入力する", async () => {
      renderContent();
      click("D2-0009の取り崩しを取り消す");
      await submit("取り消す");
      expect(screen.getByText("作ったタスクの扱いを選択してください")).toBeInTheDocument();

      choose(/^スコープ変更として残す/);
      await submit("取り消す");
      expect(screen.getByText("承認者を入力してください")).toBeInTheDocument();
      expect(cancelBufferDrawdown).not.toHaveBeenCalled();

      input("取り消しの理由", "範囲外の作業だった");
      choose("有償");
      input("承認者", "部門長");
      input("承認日", "2026/10/19");
      await submit("取り消す");

      expect(sentBy(cancelBufferDrawdown)[0][1]).toEqual({
        planVersion: 9,
        drawdownEntryId: 51,
        reason: "範囲外の作業だった",
        task: {
          handling: "RECLASSIFY",
          approval: { isPaid: true, approver: "部門長", approvedOn: iso("2026-10-19") },
        },
      });
    });
  });

  describe("解放", () => {
    it("明細ごとに、上限までの工数を解放する", async () => {
      renderContent();
      click("外部API仕様の確定遅れを解放");
      expect(screen.getByRole("dialog")).toHaveTextContent("70h まで");
      input("工数（h）", "70.5");
      input("解放の理由", "仕様が確定した");
      await submit("解放する");
      expect(screen.getByText("この明細で解放できるのは、70h までです")).toBeInTheDocument();
      expect(releaseBuffer).not.toHaveBeenCalled();

      input("工数（h）", "70");
      await submit("解放する");
      expect(sentBy(releaseBuffer)).toEqual([[3, { planVersion: 9, itemId: 2, hours: 70, reason: "仕様が確定した" }]]);
      expectClosed();
    });

    it("解放できる分がない明細では、操作できない", () => {
      const [first, ...rest] = operations.items;
      renderContent({ operations: { ...operations, items: [{ ...first, releasableHours: 0 }, ...rest] } });

      expect(screen.getByRole("button", { name: "見積もりのブレを解放" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "外部API仕様の確定遅れを解放" })).toBeEnabled();
    });
  });

  describe("見直し", () => {
    it("リスクの状態と現在の発生確率を変える。段階を変えなければ、今の値のままと分かる", async () => {
      renderContent();
      expect(screen.queryByRole("button", { name: "見積もりのブレを見直す" })).not.toBeInTheDocument();
      click("外部API仕様の確定遅れを見直す");
      expect(screen.getByRole("dialog")).toHaveTextContent("確保量は変わりません");
      expect(screen.getByRole("radio", { name: "未発生" })).toBeChecked();
      expect(screen.getByRole("radio", { name: "中（45%）" })).toBeChecked();
      choose("クローズ");
      choose("低（10%）");
      await submit("更新する");

      expect(sentBy(reviewBufferRisk)).toEqual([
        [3, { planVersion: 9, itemId: 2, status: "CLOSED", probabilityLevel: "LOW" }],
      ]);
      expectClosed();
    });
  });

  describe("追加", () => {
    const fillApproval = () => {
      input("追加の理由", "決裁の変更");
      input("承認者", "部門長");
      input("承認日", "2026/10/19");
    };
    const approval = { reason: "決裁の変更", approver: "部門長", approvedOn: iso("2026-10-19") };

    it("リスクの明細を、承認の情報と一緒に登録する", async () => {
      renderContent();
      click("バッファを追加");
      choose("リスク");
      input("内容", "主要メンバーの離脱");
      input("リスクの記述", "引き継ぎが発生する");
      input("影響工数（h）", "150");
      input("影響工数の内訳", "引き継ぎ 150h");
      choose("高（80%）");
      input("発生確率の根拠", "異動の打診があった");
      input("不要になる条件", "結合テストの完了");
      fillApproval();
      await submit("追加する");

      expect(sentBy(addBuffer)).toEqual([
        [
          3,
          {
            planVersion: 9,
            item: {
              type: "RISK",
              title: "主要メンバーの離脱",
              riskDescription: "引き継ぎが発生する",
              impactHours: 150,
              impactBreakdown: "引き継ぎ 150h",
              probabilityLevel: "HIGH",
              probabilityReason: "異動の打診があった",
              releaseCondition: "結合テストの完了",
            },
            ...approval,
          },
        ],
      ]);
      expectClosed();
    });

    it("工程を対象にした比率の明細を登録する", async () => {
      renderContent();
      click("バッファを追加");
      choose("比率（WBS全体・工程）");
      input("内容", "製造の見積もりのブレ");
      select("対象", "製造");
      input("比率（%）", "5");
      input("比率の理由", "精度が低い");
      fillApproval();
      await submit("追加する");

      expect(sentBy(addBuffer)[0][1]).toEqual({
        planVersion: 9,
        item: {
          type: "RATIO",
          title: "製造の見積もりのブレ",
          phaseId: 20,
          ratioPct: 5,
          ratioReason: "精度が低い",
          releaseCondition: "",
        },
        ...approval,
      });
    });

    it("スコープ変更で増えた範囲を対象にできる。追加済みのスコープ変更は見分けられる", async () => {
      renderContent();
      click("バッファを追加");
      choose("比率（スコープ変更で増えた範囲）");
      await submit("追加する");
      expect(screen.getByText("対象のスコープ変更を選択してください")).toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole("combobox", { name: "対象のスコープ変更" }), { key: "Enter" });
      expect(screen.getByRole("option", { name: "2026/10/15 帳票の追加（+200h）・追加済み" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("option", { name: "2026/10/18 監査ログの追加（+30h）" }));
      input("内容", "監査ログの見積もりのブレ");
      input("比率（%）", "10");
      input("比率の理由", "当初と同じ");
      fillApproval();
      await submit("追加する");

      expect(sentBy(addBuffer)[0][1]).toEqual({
        planVersion: 9,
        item: {
          type: "SCOPE_CHANGE_RATIO",
          title: "監査ログの見積もりのブレ",
          scopeChangeId: 32,
          ratioPct: 10,
          ratioReason: "当初と同じ",
          releaseCondition: "",
        },
        ...approval,
      });
    });

    it("工数が増えたスコープ変更がなければ、対象に選べない", () => {
      renderContent({ operations: { ...operations, scopeChanges: [] } });
      click("バッファを追加");

      expect(screen.getByRole("radio", { name: "比率（スコープ変更で増えた範囲）" })).toBeDisabled();
    });

    it("スコープ変更の登録から続けて開いたときは、そのスコープ変更を選んだ状態で始まる", () => {
      renderContent({ initialScopeChangeId: 32 });

      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.getByRole("radio", { name: "比率（スコープ変更で増えた範囲）" })).toBeChecked();
      expect(dialog.getByRole("combobox", { name: "対象のスコープ変更" })).toHaveTextContent("監査ログの追加");

      fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
      expectClosed();
      expect(mockRouter.replace).toHaveBeenCalledWith("/wbs/3/buffer", { scroll: false }); // 読み込み直しても開かないように
    });

    it("続けて開くスコープ変更が見つからなければ、何も開かない", () => {
      renderContent({ initialScopeChangeId: 99 });

      expectClosed();
    });
  });
});
