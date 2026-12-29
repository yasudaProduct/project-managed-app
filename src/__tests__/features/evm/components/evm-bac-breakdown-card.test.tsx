import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { BacBreakdownDto } from "@/applications/plan-change/plan-change-dto";
import { EvmBacBreakdownCard } from "@/features/evm/components/evm-bac-breakdown-card";

const change = (id: number, deltaHours: number, description: string, approval: { isPaid: boolean; approver: string } | null) => ({
  id,
  changedOn: "2026-10-20T00:00:00.000Z",
  deltaHours,
  description,
  approval,
});
const breakdown: BacBreakdownDto = {
  initialHours: 1000,
  drawdown: { hours: 0, entries: [] },
  categories: [
    {
      category: "SCOPE_CHANGE",
      deltaHours: 200,
      changes: [
        change(1, 250, "帳票の追加", { isPaid: false, approver: "部門長" }),
        change(2, -50, "旧画面の削減", { isPaid: true, approver: "顧客" }),
      ],
    },
    { category: "REPLAN", deltaHours: 0, changes: [change(3, 0, "タスクAを A1・A2 に分割", null)] },
    { category: "CORRECTION", deltaHours: 0, changes: [] },
  ],
  currentHours: 1200,
  unexplainedHours: 0,
};

/** BAC の内訳（docs/specs/15-buffer.md 8章） */
describe("EvmBacBreakdownCard", () => {
  it("当初BACから現在のBACまでの差を、変更のあった区分ごとに示す", () => {
    render(<EvmBacBreakdownCard wbsId={3} breakdown={breakdown} />);

    const valueOf = (label: string | RegExp) => screen.getByText(label).closest("[data-breakdown-row]");
    expect(valueOf("当初BAC")).toHaveTextContent("1,000h");
    expect(valueOf(/スコープ変更/)).toHaveTextContent("2件+200h");
    expect(valueOf(/計画の詳細化・組み替え/)).toHaveTextContent("1件0h");
    expect(screen.queryByText(/入力の誤りの訂正/)).not.toBeInTheDocument();
    expect(valueOf("現在のBAC")).toHaveTextContent("1,200h");
    expect(screen.queryByText(/理由の記録がない差/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "計画変更" })).toHaveAttribute("href", "/wbs/3/plan-changes");
  });

  it("変更ごとに、日付・説明・有償無償と承認者・増減を示す", () => {
    render(<EvmBacBreakdownCard wbsId={3} breakdown={breakdown} />);

    expect(screen.getByText(/帳票の追加/).closest("li")).toHaveTextContent("2026/10/20 帳票の追加（無償、承認：部門長）+250h");
    expect(screen.getByText(/旧画面の削減/).closest("li")).toHaveTextContent("（有償、承認：顧客）-50h");
    expect(screen.getByText(/タスクAを/).closest("li")).toHaveTextContent("2026/10/20 タスクAを A1・A2 に分割0h");
  });

  it("取り崩しは、理由の区分と作ったタスクを添えて示す", () => {
    const drawdown: BacBreakdownDto["drawdown"] = {
      hours: 80,
      entries: [
        {
          id: 51,
          entryDate: "2026-10-18T00:00:00.000Z",
          hours: 80,
          cause: "RISK_OCCURRENCE",
          reason: "外部API仕様の確定が遅れた",
          taskNo: "D1-0051",
          taskName: "連携処理の作り直し",
        },
      ],
    };
    render(<EvmBacBreakdownCard wbsId={3} breakdown={{ ...breakdown, drawdown, currentHours: 1280 }} />);

    expect(screen.getByText("バッファの取り崩し").closest("[data-breakdown-row]")).toHaveTextContent("1件+80h");
    expect(screen.getByText(/D1-0051/).closest("li")).toHaveTextContent(
      "2026/10/18 D1-0051 連携処理の作り直し（リスクの発生：外部API仕様の確定が遅れた）+80h"
    );
  });

  it("取り崩しがなければ、取り崩しの行は出さない", () => {
    render(<EvmBacBreakdownCard wbsId={3} breakdown={breakdown} />);

    expect(screen.queryByText("バッファの取り崩し")).not.toBeInTheDocument();
  });

  it("理由の記録がない差があれば、警告する", () => {
    render(<EvmBacBreakdownCard wbsId={3} breakdown={{ ...breakdown, currentHours: 1215, unexplainedHours: 15 }} />);

    expect(screen.getByText("理由の記録がない差").closest("[data-breakdown-row]")).toHaveTextContent("+15h");
    expect(screen.getByRole("alert")).toHaveTextContent("計画変更として記録されていない変更があります");
  });

  it("取り崩しも計画変更もなければ、その旨を示す", () => {
    render(
      <EvmBacBreakdownCard
        wbsId={3}
        breakdown={{
          ...breakdown,
          categories: breakdown.categories.map((row) => ({ ...row, deltaHours: 0, changes: [] })),
          currentHours: 1000,
        }}
      />
    );

    expect(screen.getByText("確定してからの取り崩しと計画変更はありません。")).toBeInTheDocument();
  });
});
