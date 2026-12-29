import type { BufferTrajectoryPoint } from "@/applications/evm/evm-dashboard-dto";

/** [出来高率, 消化率]（単位は%） */
type Coordinate = [number, number];

/** 軸の最大値(%) */
export type FeverChartMax = { progress: number; consumption: number };

export type FeverZone = { zone: BufferTrajectoryPoint["zone"]; points: Coordinate[] };

const AXIS_STEP = 20;

/** 軸の最大値。消化率100%（使い切り）の境界が見えるように、縦軸は120%までを最低限とする */
export function getFeverChartMax(
  points: ReadonlyArray<Pick<BufferTrajectoryPoint, "progressPct" | "consumptionPct">>
): FeverChartMax {
  const fit = (minimum: number, values: number[]) =>
    Math.max(minimum, Math.ceil(Math.max(0, ...values) / AXIS_STEP) * AXIS_STEP);
  return {
    progress: fit(100, points.map(({ progressPct }) => progressPct)),
    consumption: fit(120, points.map(({ consumptionPct }) => consumptionPct ?? 0)),
  };
}

/**
 * 判定の領域を、重ならない多角形で表す（docs/specs/15-buffer.md 9章）。
 * 健全と注意の上限は「出来高率 ＋ 境界」で上がり、消化率100%からは出来高率によらず危険になる
 */
export function buildFeverZones(
  { healthyMarginPt, criticalMarginPt }: { healthyMarginPt: number; criticalMarginPt: number },
  max: FeverChartMax
): FeverZone[] {
  const upperLimit = (marginPt: number): Coordinate[] => [
    [0, marginPt],
    [100 - marginPt, 100],
    [max.progress, 100],
  ];
  const healthyLimit = upperLimit(healthyMarginPt);
  const warningLimit = upperLimit(criticalMarginPt);
  return [
    { zone: "healthy", points: [[0, 0], ...healthyLimit, [max.progress, 0]] },
    { zone: "warning", points: [...healthyLimit, ...[...warningLimit].reverse()] },
    { zone: "critical", points: [...warningLimit, [max.progress, max.consumption], [0, max.consumption]] },
  ];
}
