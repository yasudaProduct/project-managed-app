import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { BufferTrajectoryPoint } from "@/applications/evm/evm-dashboard-dto";
import { EvmBufferFeverChart } from "@/features/evm/components/evm-buffer-fever-chart";

const point = (
  ymd: string,
  progressPct: number,
  consumptionPct: number | null,
  zone: BufferTrajectoryPoint["zone"]
): BufferTrajectoryPoint => ({ date: `${ymd}T00:00:00.000Z`, progressPct, consumptionPct, zone });

/** フィーバーチャート（docs/specs/15-buffer.md 9章）。図は jsdom で描かれないため、同じ値を示す表で確かめる */
describe("EvmBufferFeverChart", () => {
  beforeAll(() => {
    // jsdom にないため、図の大きさを測る仕組みだけを補う
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  const margins = { healthyMarginPt: 0, criticalMarginPt: 20 };
  const trajectory = [
    point("2026-10-20", 10, 0, "healthy"),
    point("2026-11-02", 37.04, 52.94, "warning"),
    point("2026-11-09", 50, null, "critical"),
  ];

  it("確認日ごとの出来高率・消化率・判定を、古い順の表でも示す", () => {
    render(<EvmBufferFeverChart trajectory={trajectory} margins={margins} />);

    const [header, ...rows] = within(screen.getByRole("table", { hidden: true })).getAllByRole("row", { hidden: true });
    expect(header).toHaveTextContent("確認日出来高率消化率判定");
    expect(rows.map((row) => row.textContent)).toEqual([
      "2026/10/2010.0%0.0%健全",
      "2026/11/0237.0%52.9%注意",
      "2026/11/0950.0%—危険", // すべて解放して分母がない
    ]);
  });

  it("確定日から始まる軌跡であることを説明する", () => {
    render(<EvmBufferFeverChart trajectory={trajectory} margins={margins} />);

    expect(screen.getByText(/2026\/10\/20 の確定から/)).toBeInTheDocument();
  });

  it("点が1つしかないうちは、方向はまだ分からないと伝える", () => {
    render(<EvmBufferFeverChart trajectory={trajectory.slice(0, 1)} margins={margins} />);

    expect(screen.getByText(/次の確認日から/)).toBeInTheDocument();
  });
});
