import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { PlanChangeDto, PlanChangeOverviewDto } from "@/applications/plan-change/plan-change-dto";
import { PlanChangeListContent } from "@/features/plan-change/components/plan-change-list-content";

const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
const baseline = (manHours: number, start = "2026-10-05", end = "2026-10-09") => ({
  startDate: iso(start),
  endDate: iso(end),
  manHours,
});

const scopeChange: PlanChangeDto = {
  id: 2,
  changedOn: iso("2026-10-20"),
  category: "SCOPE_CHANGE",
  approval: { isPaid: false, approver: "部門長", approvedOn: iso("2026-10-15") },
  description: "帳票の出力を追加する",
  source: "SCREEN",
  registeredBy: "PM 太郎",
  isEffective: true,
  deltaHours: 20,
  items: [
    { type: "ADD", taskNo: "D2-0007", taskName: "帳票の実装", before: null, after: baseline(30), deltaHours: 30 },
    { type: "REMOVE", taskNo: "D2-0002", taskName: "旧帳票", before: baseline(20), after: null, deltaHours: -20 },
    {
      type: "BASELINE_CHANGE",
      taskNo: "D2-0003",
      taskName: "画面の実装",
      before: baseline(40),
      after: baseline(50, "2026-10-12", "2026-10-16"),
      deltaHours: 10,
    },
  ],
};
const previousCorrection: PlanChangeDto = {
  ...scopeChange,
  id: 1,
  changedOn: iso("2026-09-01"),
  category: "CORRECTION",
  approval: null,
  description: "重複の削除",
  isEffective: false,
  deltaHours: -8,
  items: [{ type: "REMOVE", taskNo: "D1-0009", taskName: "重複", before: baseline(8), after: null, deltaHours: -8 }],
};

/** 計画変更の記録の一覧（docs/specs/15-buffer.md 8章） */
describe("PlanChangeListContent", () => {
  const renderContent = (overrides: Partial<Pick<PlanChangeOverviewDto, "planVersion" | "changes">> = {}) =>
    render(
      <PlanChangeListContent
        wbsId={3}
        wbsName="基幹刷新"
        isConfirmed={overrides.planVersion !== null}
        changes={overrides.changes ?? [scopeChange, previousCorrection]}
      />
    );
  const record = (description: string) => screen.getByRole("article", { name: new RegExp(description) });

  it("記録ごとに、理由・承認・増減の合計・登録者を表示する", () => {
    renderContent();

    const article = record("帳票の出力を追加する");
    expect(article).toHaveTextContent("スコープ変更");
    expect(article).toHaveTextContent("無償（承認：部門長、2026/10/15）");
    expect(article).toHaveTextContent("+20h");
    expect(article).toHaveTextContent("2026/10/20");
    expect(article).toHaveTextContent("PM 太郎");
  });

  it("タスクごとに、変更前と変更後の基準を表示する", () => {
    renderContent();

    const row = (name: RegExp) => within(record("帳票の出力を追加する")).getByRole("row", { name });
    expect(row(/D2-0007/)).toHaveTextContent("追加D2-0007 帳票の実装—2026/10/05 〜 2026/10/09、30h+30h");
    expect(row(/D2-0002/)).toHaveTextContent("削除D2-0002 旧帳票2026/10/05 〜 2026/10/09、20h—-20h");
    expect(row(/D2-0003/)).toHaveTextContent(
      "基準の変更D2-0003 画面の実装2026/10/05 〜 2026/10/09、40h2026/10/12 〜 2026/10/16、50h+10h"
    );
  });

  it("確定し直す前の記録は、BAC の内訳に数えないことを示す", () => {
    renderContent();

    expect(record("重複の削除")).toHaveTextContent("確定し直す前の記録");
    expect(record("帳票の出力を追加する")).not.toHaveTextContent("確定し直す前の記録");
  });

  it("確定後は、登録の画面を開ける", () => {
    renderContent({ changes: [] });

    expect(screen.getByRole("link", { name: "計画変更を登録" })).toHaveAttribute("href", "/wbs/3/plan-changes/new");
    expect(screen.getByText("計画変更の記録はありません。")).toBeInTheDocument();
  });

  it("未確定なら登録できず、タスクを直接変えられることを案内する。これまでの記録は見られる", () => {
    renderContent({ planVersion: null });

    expect(screen.queryByRole("link", { name: "計画変更を登録" })).not.toBeInTheDocument();
    expect(screen.getByText(/バッファ計画が確定していないため、記録は必要ありません/)).toBeInTheDocument();
    expect(record("帳票の出力を追加する")).toBeInTheDocument();
  });
});
