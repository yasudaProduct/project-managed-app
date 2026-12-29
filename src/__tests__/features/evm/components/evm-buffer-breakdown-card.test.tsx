import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { BufferConsumptionBreakdown } from "@/applications/evm/evm-dashboard-dto";
import { EvmBufferBreakdownCard } from "@/features/evm/components/evm-buffer-breakdown-card";

const breakdown: BufferConsumptionBreakdown = {
  overrun: {
    total: 35,
    phases: [
      { key: "phase:10", name: "設計", value: 50 },
      { key: "phase:20", name: "製造", value: -15 },
    ],
  },
  drawdown: { total: 80, risks: [{ itemId: 2, title: "外部API仕様の確定遅れ", value: 60 }], omission: 20 },
  releases: [
    {
      id: 56,
      entryDate: "2026-11-05T00:00:00.000Z",
      itemTitle: "見積もりのブレ",
      destination: "PROFIT_FORECAST",
      reason: "見積もりが固まった",
      value: 15,
    },
  ],
};

/** 消化の内訳（docs/specs/15-buffer.md 9章） */
describe("EvmBufferBreakdownCard", () => {
  const rowOf = (label: string | RegExp) => screen.getByText(label).closest("[data-breakdown-row]");

  it("超過を工程別に、取り崩しを理由別・リスクの明細別に示し、合計が消化量になる", () => {
    render(<EvmBufferBreakdownCard breakdown={breakdown} calculationMode="hours" />);

    expect(rowOf("超過（AC − EV）")).toHaveTextContent("35.0h");
    expect(rowOf("設計")).toHaveTextContent("50.0h");
    expect(rowOf("製造")).toHaveTextContent("-15.0h");
    expect(rowOf("取り崩し")).toHaveTextContent("80.0h");
    expect(rowOf("リスクの発生：外部API仕様の確定遅れ")).toHaveTextContent("60.0h");
    expect(rowOf("計画漏れ")).toHaveTextContent("20.0h");
    expect(rowOf("消化量の合計")).toHaveTextContent("115.0h");
  });

  it("解放は、消化に数えない履歴として示す", () => {
    render(<EvmBufferBreakdownCard breakdown={breakdown} calculationMode="hours" />);

    expect(screen.getByText(/解放（消化には数えません）/)).toBeInTheDocument();
    expect(rowOf(/見積もりのブレ/)).toHaveTextContent("2026/11/05 見積もりのブレ（見込み利益の上方修正）15.0h");
  });

  it("工程の差の合計がマイナスなら、超過を 0 とする理由を示す", () => {
    const overrun = { total: 0, phases: [{ key: "phase:10", name: "設計", value: -40 }] };
    render(<EvmBufferBreakdownCard breakdown={{ ...breakdown, overrun }} calculationMode="hours" />);

    expect(rowOf("超過（AC − EV）")).toHaveTextContent("0.0h");
    expect(screen.getByText(/全体では予算内のため、超過は 0 とします/)).toBeInTheDocument();
  });

  it("消化も解放もなければ、その旨だけを示す", () => {
    render(
      <EvmBufferBreakdownCard
        breakdown={{ overrun: { total: 0, phases: [] }, drawdown: { total: 0, risks: [], omission: 0 }, releases: [] }}
        calculationMode="hours"
      />
    );

    expect(screen.getByText("まだ消化していません。")).toBeInTheDocument();
    expect(screen.queryByText(/解放/)).not.toBeInTheDocument();
  });

  it("金額モードでは金額で示す", () => {
    render(<EvmBufferBreakdownCard breakdown={breakdown} calculationMode="cost" />);

    expect(rowOf("取り崩し")).toHaveTextContent("¥80");
  });
});
