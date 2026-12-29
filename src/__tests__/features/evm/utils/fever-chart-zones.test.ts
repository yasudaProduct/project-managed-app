import { buildFeverZones, getFeverChartMax } from "@/features/evm/utils/fever-chart-zones";

/** フィーバーチャートの領域（docs/specs/15-buffer.md 9章「判定」）。座標は [出来高率, 消化率] */
describe("buildFeverZones", () => {
  const max = { progress: 100, consumption: 120 };

  it("境界は出来高率に平行に上がり、消化率100%で頭打ちになる", () => {
    expect(buildFeverZones({ healthyMarginPt: 0, criticalMarginPt: 20 }, max)).toEqual([
      { zone: "healthy", points: [[0, 0], [0, 0], [100, 100], [100, 100], [100, 0]] },
      { zone: "warning", points: [[0, 0], [100, 100], [100, 100], [100, 100], [80, 100], [0, 20]] },
      { zone: "critical", points: [[0, 20], [80, 100], [100, 100], [100, 120], [0, 120]] },
    ]);
  });

  it("出来高率が100%を超える軸でも、境界は100%で頭打ちになる", () => {
    const [healthy] = buildFeverZones({ healthyMarginPt: 10, criticalMarginPt: 30 }, { progress: 130, consumption: 120 });

    expect(healthy.points).toEqual([[0, 0], [0, 10], [90, 100], [130, 100], [130, 0]]);
  });
});

describe("getFeverChartMax", () => {
  const point = (progressPct: number, consumptionPct: number | null) => ({ progressPct, consumptionPct });

  it("消化率100%の線が見えるように、縦軸は120%まで、横軸は100%までを最低限とする", () => {
    expect(getFeverChartMax([point(50, 67.6), point(10, null)])).toEqual({ progress: 100, consumption: 120 });
  });

  it("超える点があれば、20%刻みで広げる", () => {
    expect(getFeverChartMax([point(104, 131), point(50, 90)])).toEqual({ progress: 120, consumption: 140 });
  });
});
