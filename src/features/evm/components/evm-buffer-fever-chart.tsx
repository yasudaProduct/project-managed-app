"use client";

import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  usePlotArea,
  XAxis,
  YAxis,
} from "recharts";
import type { BufferTrajectoryPoint } from "@/applications/evm/evm-dashboard-dto";
import { BUFFER_ZONE_LABELS } from "@/features/buffer/components/buffer-status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/utils/date-util";
import { buildFeverZones, getFeverChartMax, type FeverChartMax } from "../utils/fever-chart-zones";

type FeverChartMargins = { healthyMarginPt: number; criticalMarginPt: number };

type EvmBufferFeverChartProps = {
  /** 確定日から今日まで（古い順） */
  trajectory: BufferTrajectoryPoint[];
  margins: FeverChartMargins;
};

/** 判定の領域の色。判定のバッジと同じ色相を薄く敷く */
const ZONE_COLORS: Record<BufferTrajectoryPoint["zone"], string> = {
  healthy: "#22c55e",
  warning: "#eab308",
  critical: "#dc2626",
};
const ZONE_OPACITY = 0.18;
const TRAJECTORY_COLOR = "#2563eb";
const TEXT_COLOR = "hsl(var(--muted-foreground))";
/** これより点が多いとき（日次で長く続く案件など）は、最初と最後以外の印を省いて線だけにする */
const MAX_MARKERS = 30;

const formatPct = (value: number | null) => (value === null ? "—" : `${value.toFixed(1)}%`);
const formatPointDate = (date: string) => formatDate(new Date(date), "YYYY/MM/DD");

/**
 * フィーバーチャート（docs/specs/15-buffer.md 9章）。
 * 確認日ごとの出来高率と消化率を線でつなぎ、バッファの減り方がどちらへ向かっているかを見る。
 */
export function EvmBufferFeverChart({ trajectory, margins }: EvmBufferFeverChartProps) {
  const max = getFeverChartMax(trajectory);
  const plotted = trajectory.filter(({ consumptionPct }) => consumptionPct !== null);
  const confirmedOn = trajectory[0]?.date;
  const today = trajectory.at(-1)?.date;

  const renderPoint = ({ cx = 0, cy = 0, payload }: { cx?: number; cy?: number; payload?: BufferTrajectoryPoint }) => {
    const isToday = payload?.date === today;
    const isEdge = isToday || payload?.date === confirmedOn;
    // 右端に近い点の文字は、描画範囲からはみ出さないように左側へ置く
    const isNearRight = (payload?.progressPct ?? 0) > max.progress * 0.9;
    return (
      <g>
        {/* 小さな印でも指しやすいように、当たり判定を広げる */}
        <circle cx={cx} cy={cy} r={12} fill="transparent" />
        {(isEdge || plotted.length <= MAX_MARKERS) && (
          <circle cx={cx} cy={cy} r={isToday ? 6 : 4} fill={TRAJECTORY_COLOR} stroke="hsl(var(--card))" strokeWidth={2} />
        )}
        {isEdge && (
          <text
            x={isNearRight ? cx - 10 : cx + 10}
            y={cy - 8}
            textAnchor={isNearRight ? "end" : "start"}
            fontSize={12}
            fill="hsl(var(--foreground))"
          >
            {isToday ? "今日" : "確定"}
          </text>
        )}
      </g>
    );
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">フィーバーチャート</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ResponsiveContainer width="100%" height={300}>
          <ScatterChart margin={{ top: 8, right: 24, bottom: 16, left: 0 }}>
            <FeverZones margins={margins} max={max} />
            <CartesianGrid stroke="hsl(var(--border))" />
            <XAxis
              type="number"
              dataKey="progressPct"
              domain={[0, max.progress]}
              tickCount={max.progress / 20 + 1}
              unit="%"
              fontSize={12}
              label={{ value: "出来高率", position: "insideBottom", offset: -10, fontSize: 12, fill: TEXT_COLOR }}
            />
            <YAxis
              type="number"
              dataKey="consumptionPct"
              domain={[0, max.consumption]}
              tickCount={max.consumption / 20 + 1}
              unit="%"
              fontSize={12}
              label={{ value: "消化率", angle: -90, position: "insideLeft", offset: 12, fontSize: 12, fill: TEXT_COLOR }}
            />
            <Tooltip content={<PointTooltip />} cursor={false} />
            <Scatter
              data={plotted}
              line={{ stroke: TRAJECTORY_COLOR, strokeWidth: 2 }}
              lineType="joint"
              shape={renderPoint}
              isAnimationActive={false}
            />
          </ScatterChart>
        </ResponsiveContainer>
        <ul className="flex justify-center gap-4 text-xs text-muted-foreground">
          {(["healthy", "warning", "critical"] as const).map((zone) => (
            <li key={zone} className="flex items-center gap-1">
              <span
                className="h-3 w-3 rounded-sm border"
                style={{ backgroundColor: `${ZONE_COLORS[zone]}55`, borderColor: ZONE_COLORS[zone] }}
              />
              {BUFFER_ZONE_LABELS[zone]}
            </li>
          ))}
        </ul>
        {confirmedOn && (
          <p className="text-xs text-muted-foreground">
            {trajectory.length > 1
              ? `${formatPointDate(confirmedOn)} の確定から今日まで、進捗確認サイクルごとの動きです。右へ進むほど作業が進み、上へ行くほどバッファが減っています。1点ではなく、線の向きで判断します。`
              : `${formatPointDate(confirmedOn)} 時点の1点だけです。次の確認日から、動きを線で示します。`}
          </p>
        )}
        <TrajectoryTable trajectory={trajectory} />
      </CardContent>
    </Card>
  );
}

/** 判定の領域。描画範囲の大きさに合わせて多角形を敷く */
function FeverZones({ margins, max }: { margins: FeverChartMargins; max: FeverChartMax }) {
  const plot = usePlotArea();
  if (!plot) return null;
  return (
    <g>
      {buildFeverZones(margins, max).map(({ zone, points }) => (
        <polygon
          key={zone}
          points={points
            .map(([progress, consumption]) => {
              const x = plot.x + (progress / max.progress) * plot.width;
              const y = plot.y + (1 - consumption / max.consumption) * plot.height;
              return `${x},${y}`;
            })
            .join(" ")}
          fill={ZONE_COLORS[zone]}
          fillOpacity={ZONE_OPACITY}
        />
      ))}
    </g>
  );
}

function PointTooltip({ payload }: { payload?: { payload: BufferTrajectoryPoint }[] }) {
  const point = payload?.[0]?.payload;
  if (!point) return null;
  return (
    <div className="space-y-0.5 rounded-md border bg-background p-2 text-xs shadow-sm">
      <p className="text-muted-foreground">{formatPointDate(point.date)}</p>
      <p>
        <strong>{formatPct(point.consumptionPct)}</strong> 消化率
      </p>
      <p>
        <strong>{formatPct(point.progressPct)}</strong> 出来高率
      </p>
      <p>
        <strong>{BUFFER_ZONE_LABELS[point.zone]}</strong> 判定
      </p>
    </div>
  );
}

function TrajectoryTable({ trajectory }: { trajectory: BufferTrajectoryPoint[] }) {
  return (
    <details>
      <summary className="cursor-pointer text-xs text-muted-foreground">確認日ごとの値</summary>
      <div className="mt-2 max-h-64 overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>確認日</TableHead>
              <TableHead className="text-right">出来高率</TableHead>
              <TableHead className="text-right">消化率</TableHead>
              <TableHead>判定</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {trajectory.map(({ date, progressPct, consumptionPct, zone }) => (
              <TableRow key={date}>
                <TableCell>{formatPointDate(date)}</TableCell>
                <TableCell className="text-right">{formatPct(progressPct)}</TableCell>
                <TableCell className="text-right">{formatPct(consumptionPct)}</TableCell>
                <TableCell>{BUFFER_ZONE_LABELS[zone]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  );
}
