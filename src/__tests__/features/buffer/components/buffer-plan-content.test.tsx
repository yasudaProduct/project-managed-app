import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { BufferPlanContent } from "@/features/buffer/components/buffer-plan-content";
import type { BufferConfirmationPreview, BufferPlanDto } from "@/applications/buffer/buffer-plan-dto";

jest.mock("@/features/buffer/actions/buffer-actions", () => ({
  addBufferItem: jest.fn(),
  updateBufferItem: jest.fn(),
  deleteBufferItem: jest.fn(),
  previewBufferConfirmation: jest.fn(),
  confirmBufferPlan: jest.fn(),
  cancelBufferConfirmation: jest.fn(),
}));
jest.mock("@/features/buffer/actions/buffer-operation-actions", () => ({}));
jest.mock("@/hooks/use-toast", () => ({ toast: jest.fn() }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn(), refresh: jest.fn() }) }));

import {
  addBufferItem,
  cancelBufferConfirmation,
  confirmBufferPlan,
  deleteBufferItem,
  previewBufferConfirmation,
  updateBufferItem,
} from "@/features/buffer/actions/buffer-actions";
import { toast } from "@/hooks/use-toast";

const ok = { success: true, data: undefined };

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

const planning: BufferPlanDto = {
  status: "PLANNING",
  items: [
    {
      id: 1,
      type: "RISK",
      title: "外部API仕様の確定遅れ",
      riskDescription: "仕様が決まらず作り直しになる",
      impactHours: 80,
      impactBreakdown: "作り直し 80h",
      probabilityLevel: "MEDIUM",
      probabilityPct: 45,
      probabilityReason: "前回も遅れた",
      releaseCondition: "外部API仕様の確定",
      securedHours: 36,
      origin: "INITIAL",
      status: "OPEN",
      currentProbabilityLevel: "MEDIUM",
      currentProbabilityPct: 45,
    },
    {
      id: 2,
      type: "RATIO",
      title: "見積もりのブレ",
      phaseId: 10,
      phaseName: "製造",
      targetHours: 600,
      ratioPct: 10,
      ratioReason: "過去の見積もり精度が±10%程度",
      releaseCondition: null,
      securedHours: 60,
      origin: "INITIAL",
      scopeChangeId: null,
    },
  ],
  securedHours: 96,
  bacHours: 1000,
  confirmation: null,
  canCancelConfirmation: false,
  history: [],
  probabilityPcts: { HIGH: 70, MEDIUM: 40, LOW: 10 },
};

const confirmed: BufferPlanDto = {
  ...planning,
  status: "CONFIRMED",
  bacHours: 1080,
  confirmation: { initialBacHours: 1000, initialBacAmount: 5800000, hourlyRate: 6000, rateMethod: "AVERAGE_RATE" },
  canCancelConfirmation: true,
  history: [
    {
      id: 90,
      type: "CONFIRM",
      entryDate: "2026-10-01T00:00:00.000Z",
      hours: 96,
      amount: 576000,
      reason: null,
      decidedBy: "山田PM",
    },
  ],
};

const preview: BufferConfirmationPreview = {
  summary: {
    version: 4,
    securedHours: 96,
    securedAmount: 576000,
    initialBacHours: 1000,
    initialBacAmount: 5800000,
    hourlyRate: 6000,
  },
  rateMethod: "AVERAGE_RATE",
  baselineFills: [
    {
      taskId: 12,
      taskNo: "D2-0001",
      name: "実装",
      startDate: "2026-10-06T00:00:00.000Z",
      endDate: "2026-10-20T00:00:00.000Z",
      manHours: 400,
    },
  ],
};

/** バッファの明細画面（docs/specs/15-buffer.md 5章・6章） */
describe("BufferPlanContent", () => {
  const renderContent = (plan: BufferPlanDto = planning, confirmationEnabled = true) =>
    render(
      <BufferPlanContent
        wbsId={3}
        wbsName="基幹刷新"
        plan={plan}
        operations={null}
        initialScopeChangeId={null}
        phases={[
          { id: 10, name: "製造" },
          { id: 20, name: "テスト" },
        ]}
        confirmationEnabled={confirmationEnabled}
      />
    );
  const click = (name: string | RegExp, scope: { getByRole: typeof screen.getByRole } = screen) =>
    fireEvent.click(scope.getByRole("button", { name }));
  const input = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  beforeEach(() => {
    jest.clearAllMocks();
    for (const action of [
      addBufferItem,
      updateBufferItem,
      deleteBufferItem,
      confirmBufferPlan,
      cancelBufferConfirmation,
    ]) {
      (action as jest.Mock).mockResolvedValue(ok);
    }
    (previewBufferConfirmation as jest.Mock).mockResolvedValue({ success: true, data: preview });
  });

  describe("表示", () => {
    it("計画中は「未確定」と、明細ごとの算定・確保量・不要になる条件、合計を表示する", () => {
      renderContent();

      expect(screen.getByText("未確定")).toBeInTheDocument();
      const risk = screen.getByRole("row", { name: /外部API仕様の確定遅れ/ });
      expect(risk).toHaveTextContent("リスク");
      expect(risk).toHaveTextContent("中 45% × 80h");
      expect(risk).toHaveTextContent("36h");
      expect(risk).toHaveTextContent("外部API仕様の確定");
      const ratio = screen.getByRole("row", { name: /見積もりのブレ/ });
      expect(ratio).toHaveTextContent("製造 600h × 10%");
      expect(ratio).toHaveTextContent("60h");
      expect(screen.getByRole("row", { name: /合計/ })).toHaveTextContent("96h");
    });

    it("対象が工程でない比率の明細は、WBS全体と表示する", () => {
      renderContent({
        ...planning,
        items: [{ ...planning.items[1], phaseId: null, phaseName: null, targetHours: 1000 } as BufferPlanDto["items"][number]],
      });

      expect(screen.getByRole("row", { name: /見積もりのブレ/ })).toHaveTextContent("WBS全体 1,000h × 10%");
    });

    it("明細がなければ、登録を促す", () => {
      renderContent({ ...planning, items: [], securedHours: 0 });

      expect(screen.getByText(/明細がありません/)).toBeInTheDocument();
    });

    it("確定後は、固定した値と履歴を表示し、明細を変更する操作を出さない", () => {
      renderContent(confirmed);

      expect(screen.getByText("確定済み")).toBeInTheDocument();
      expect(screen.getByText(/1,000h（¥5,800,000）/)).toBeInTheDocument();
      expect(screen.getByText(/¥6,000\/h（WBS平均単価）/)).toBeInTheDocument();
      const entry = screen.getByRole("row", { name: /山田PM/ });
      expect(entry).toHaveTextContent("2026/10/01");
      expect(entry).toHaveTextContent("確定");
      expect(entry).toHaveTextContent("96h");
      expect(entry).toHaveTextContent("¥576,000");
      for (const name of [/リスクを追加/, /比率を追加/, /編集/, /を削除/, "確定する"]) {
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      }
    });

    it("一度でも確定していれば、計画変更の記録を開ける（取り消した後も、それまでの記録を見られる）", () => {
      const link = () => screen.queryByRole("link", { name: "計画変更" });
      const { unmount } = renderContent();
      expect(link()).not.toBeInTheDocument();
      unmount();

      for (const plan of [confirmed, { ...planning, history: confirmed.history }]) {
        const { unmount } = renderContent(plan);
        expect(link()).toHaveAttribute("href", "/wbs/3/plan-changes");
        unmount();
      }
    });
  });

  describe("明細の登録・編集・削除", () => {
    it("リスクの明細を登録する", async () => {
      renderContent();
      click("リスクを追加");

      input("内容", "主要メンバーの離脱");
      input("リスクの記述", "離脱により引き継ぎが発生する");
      input("影響工数（h）", "150");
      input("影響工数の内訳", "引き継ぎ 150h");
      fireEvent.click(screen.getByRole("radio", { name: "低（10%）" }));
      input("発生確率の根拠", "予定はない");
      input("不要になる条件", "結合テストの完了");
      click("保存");

      await waitFor(() =>
        expect(addBufferItem).toHaveBeenCalledWith(3, {
          type: "RISK",
          title: "主要メンバーの離脱",
          riskDescription: "離脱により引き継ぎが発生する",
          impactHours: 150,
          impactBreakdown: "引き継ぎ 150h",
          probabilityLevel: "LOW",
          probabilityReason: "予定はない",
          releaseCondition: "結合テストの完了",
        })
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("比率の明細は、対象が WBS 全体のまま、不要になる条件なしで登録できる", async () => {
      renderContent();
      click("比率を追加");

      input("内容", "見積もりのブレ");
      input("比率（%）", "7.5");
      input("比率の理由", "過去の実績");
      click("保存");

      await waitFor(() =>
        expect(addBufferItem).toHaveBeenCalledWith(3, {
          type: "RATIO",
          title: "見積もりのブレ",
          phaseId: null,
          ratioPct: 7.5,
          ratioReason: "過去の実績",
          releaseCondition: "",
        })
      );
    });

    it("必須項目が空なら、項目ごとに理由を表示して登録しない", async () => {
      renderContent();
      click("リスクを追加");
      click("保存");

      expect(await screen.findByText("内容を入力してください")).toBeInTheDocument();
      expect(screen.getByText("影響工数は0より大きい数値で入力してください")).toBeInTheDocument();
      expect(screen.getByText("発生確率を選択してください")).toBeInTheDocument();
      expect(screen.getByText("不要になる条件を入力してください")).toBeInTheDocument();
      expect(addBufferItem).not.toHaveBeenCalled();
    });

    it("編集では登録済みの値を初期表示し、今の段階には登録時の確率を示す", async () => {
      renderContent();
      click("外部API仕様の確定遅れを編集");

      expect(screen.getByLabelText("影響工数（h）")).toHaveValue(80);
      expect(screen.getByRole("radio", { name: "中（45%）" })).toBeChecked();
      expect(screen.getByRole("radio", { name: "高（70%）" })).toBeInTheDocument();
      input("影響工数（h）", "100");
      click("保存");

      await waitFor(() =>
        expect(updateBufferItem).toHaveBeenCalledWith(
          3,
          1,
          expect.objectContaining({ type: "RISK", impactHours: 100, probabilityLevel: "MEDIUM" })
        )
      );
    });

    it("登録に失敗したら、理由を通知してダイアログを閉じない", async () => {
      (updateBufferItem as jest.Mock).mockResolvedValue({ success: false, error: "明細が見つかりません" });
      renderContent();
      click("見積もりのブレを編集");
      click("保存");

      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ description: "明細が見つかりません", variant: "destructive" })
        )
      );
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    it("確認してから明細を削除する", async () => {
      renderContent();
      click("見積もりのブレを削除");
      expect(deleteBufferItem).not.toHaveBeenCalled();

      click("削除する", within(screen.getByRole("alertdialog")));

      await waitFor(() => expect(deleteBufferItem).toHaveBeenCalledWith(3, 2));
    });
  });

  describe("確定と取り消し", () => {
    it("固定される値と、基準を設定するタスクを確認してから確定する", async () => {
      renderContent();
      click("確定する");

      const dialog = await screen.findByRole("dialog");
      expect(await within(dialog).findByText(/96h（¥576,000）/)).toBeInTheDocument();
      expect(within(dialog).getByText(/1,000h（¥5,800,000）/)).toBeInTheDocument();
      const fill = within(dialog).getByRole("row", { name: /D2-0001/ });
      expect(fill).toHaveTextContent("実装");
      expect(fill).toHaveTextContent("2026/10/06 〜 2026/10/20");
      expect(fill).toHaveTextContent("400h");
      expect(confirmBufferPlan).not.toHaveBeenCalled();

      click("この内容で確定する", within(dialog));

      await waitFor(() => expect(confirmBufferPlan).toHaveBeenCalledWith(3, preview.summary));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("確定できないときは、理由を表示して確定の操作を出さない", async () => {
      (previewBufferConfirmation as jest.Mock).mockResolvedValue({
        success: false,
        error: "基準も予定も入力されていないタスクがあるため、確定できません（D3-0001）",
      });
      renderContent();
      click("確定する");

      expect(await screen.findByText(/D3-0001/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "この内容で確定する" })).not.toBeInTheDocument();
    });

    it("確認した後に内容が変わっていたら、理由を通知し、最新の内容を確認し直せる", async () => {
      (confirmBufferPlan as jest.Mock).mockResolvedValue({ success: false, error: "もう一度内容を確認してください" });
      renderContent();
      click("確定する");
      await screen.findByText(/96h（¥576,000）/);
      (previewBufferConfirmation as jest.Mock).mockResolvedValue({
        success: true,
        data: { ...preview, summary: { ...preview.summary, securedHours: 100, securedAmount: 600000 } },
      });

      click("この内容で確定する");

      expect(await screen.findByText(/100h（¥600,000）/)).toBeInTheDocument();
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "もう一度内容を確認してください", variant: "destructive" })
      );
    });

    it("理由を入力して確定を取り消す", async () => {
      renderContent(confirmed);
      click("確定を取り消す");
      click("取り消す");
      expect(await screen.findByText("取り消しの理由を入力してください")).toBeInTheDocument();
      expect(cancelBufferConfirmation).not.toHaveBeenCalled();

      input("取り消しの理由", "影響工数の入力誤り");
      click("取り消す");

      await waitFor(() => expect(cancelBufferConfirmation).toHaveBeenCalledWith(3, "影響工数の入力誤り"));
    });

    it("確定後の操作が台帳にあれば、取り消せない", () => {
      renderContent({ ...confirmed, canCancelConfirmation: false });

      expect(screen.getByRole("button", { name: "確定を取り消す" })).toBeDisabled();
    });

    it("明細がなければ、確定できない", () => {
      renderContent({ ...planning, items: [], securedHours: 0 });

      expect(screen.getByRole("button", { name: "確定する" })).toBeDisabled();
    });

    it("機能フラグが無効なら、確定と取り消しの操作を出さない（明細の登録はできる）", async () => {
      const { unmount } = renderContent(planning, false);
      expect(screen.queryByRole("button", { name: "確定する" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "リスクを追加" })).toBeEnabled();
      unmount();

      renderContent(confirmed, false);
      expect(screen.queryByRole("button", { name: "確定を取り消す" })).not.toBeInTheDocument();
      await act(async () => {});
    });
  });
});
