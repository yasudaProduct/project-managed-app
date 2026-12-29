import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { EvmBufferCard } from "@/features/evm/components/evm-buffer-card";
import type { EvmBufferStatus } from "@/applications/evm/evm-dashboard-dto";

/** 数値は docs/specs/15-buffer.md 付録の計算例 */
const consumption: EvmBufferStatus = {
  status: "CONFIRMED",
  secured: 170,
  unused: 90,
  overrun: 35,
  remaining: 55,
  consumed: 115,
  consumptionPct: 67.647,
  progressPct: 50,
  zone: "warning",
  forecastRemaining: 20,
  healthyMarginPt: 0,
  criticalMarginPt: 20,
};

describe("EvmBufferCard", () => {
  it("確定後は、判定・消化率・出来高率・バッファ残・超過を表示する", () => {
    render(<EvmBufferCard wbsId={3} buffer={consumption} calculationMode="hours" />);

    expect(screen.getByText("注意")).toBeInTheDocument();
    expect(screen.getByText("67.6%")).toBeInTheDocument();
    expect(screen.getByText("50.0%")).toBeInTheDocument();
    expect(screen.getByText(/残り 55.0h \/ 確保量 170.0h/)).toBeInTheDocument();
    expect(screen.getByText(/超過による消化 35.0h/)).toBeInTheDocument();
  });

  it.each([
    ["healthy", "健全"],
    ["critical", "危険"],
  ] as const)("判定が %s なら「%s」と表示する", (zone, label) => {
    render(<EvmBufferCard wbsId={3} buffer={{ ...consumption, zone }} calculationMode="hours" />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("判定の境界は、プロジェクト設定の値で説明する", () => {
    render(
      <EvmBufferCard
        wbsId={3}
        buffer={{ ...consumption, healthyMarginPt: 5, criticalMarginPt: 15 }}
        calculationMode="hours"
      />
    );

    expect(screen.getByText(/出来高率 ＋ 5pt/)).toBeInTheDocument();
    expect(screen.getByText(/出来高率 ＋ 15pt/)).toBeInTheDocument();
  });

  it("金額モードでは金額で表示し、不足はマイナスで示す", () => {
    render(
      <EvmBufferCard
        wbsId={3}
        buffer={{ ...consumption, secured: 850000, remaining: -50000, consumptionPct: 105.9, zone: "critical" }}
        calculationMode="cost"
      />
    );

    expect(screen.getByText(/残り ¥-50,000 \/ 確保量 ¥850,000/)).toBeInTheDocument();
  });

  it("すべて解放して分母がないときは、消化率を「—」と表示する", () => {
    render(
      <EvmBufferCard wbsId={3} buffer={{ ...consumption, consumptionPct: null, zone: "healthy" }} calculationMode="hours" />
    );

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  describe("着地見込み", () => {
    const renderForecast = (forecastRemaining: number | null) =>
      render(<EvmBufferCard wbsId={3} buffer={{ ...consumption, forecastRemaining }} calculationMode="hours" />);

    it("完了時のバッファ残見込みを示す", () => {
      renderForecast(20);

      expect(screen.getByText(/完了時のバッファ残見込み 20.0h/)).toBeInTheDocument();
      expect(screen.queryByText(/エスカレーション/)).not.toBeInTheDocument();
    });

    it("マイナスなら、エスカレーションの検討を促す", () => {
      renderForecast(-30.5);

      expect(screen.getByText(/完了時のバッファ残見込み -30.5h/)).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("エスカレーションを検討してください");
    });

    it("EAC を計算できないときは、理由を添える", () => {
      renderForecast(null);

      expect(screen.getByText(/完了時のバッファ残見込みは、出来高がまだないため計算できません/)).toBeInTheDocument();
    });
  });

  it("スコープ変更で増えた分のバッファを追加した記録がなければ、判定が厳しめに出ることを注記する", () => {
    const { rerender } = render(
      <EvmBufferCard wbsId={3} buffer={consumption} calculationMode="hours" unbufferedScopeHours={200} />
    );
    expect(screen.getByText(/スコープ変更で BAC が 200h 増えています/)).toHaveTextContent("判定は厳しめに出ます");

    rerender(<EvmBufferCard wbsId={3} buffer={consumption} calculationMode="hours" unbufferedScopeHours={0} />);
    expect(screen.queryByText(/スコープ変更で/)).not.toBeInTheDocument();
  });

  it("未確定なら「未確定」とだけ示し、判定も消化率も出さない", () => {
    render(<EvmBufferCard wbsId={3} buffer={{ status: "UNCONFIRMED" }} calculationMode="hours" />);

    expect(screen.getByText("未確定")).toBeInTheDocument();
    expect(screen.queryByText("消化率")).not.toBeInTheDocument();
    expect(screen.queryByText(/健全|注意|危険/)).not.toBeInTheDocument();
  });

  it("バッファ計画の画面へ移動できる", () => {
    render(<EvmBufferCard wbsId={3} buffer={consumption} calculationMode="hours" />);

    expect(screen.getByRole("link", { name: "バッファ計画" })).toHaveAttribute("href", "/wbs/3/buffer");
  });
});
