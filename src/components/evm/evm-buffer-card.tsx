import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatEvmValue } from "@/utils/evm-format";
import type { EvmBufferStatus } from "@/applications/evm/evm-dashboard-dto";
import type { EvmCalculationMode } from "@/types/evm";

type EvmBufferCardProps = {
  wbsId: number;
  buffer: EvmBufferStatus;
  calculationMode: EvmCalculationMode;
};

type ConfirmedBuffer = Extract<EvmBufferStatus, { status: "CONFIRMED" }>;

const ZONE_BADGES: Record<ConfirmedBuffer["zone"], { label: string; className: string }> = {
  healthy: { label: "健全", className: "bg-green-500 hover:bg-green-500" },
  warning: { label: "注意", className: "bg-yellow-500 hover:bg-yellow-500" },
  critical: { label: "危険", className: "bg-red-600 hover:bg-red-600" },
};

/**
 * バッファの消化と判定（docs/specs/15-buffer.md 9章）。
 * バッファの減り方（消化率）が、作業の進み方（出来高率）より速くないかを示す。
 */
export function EvmBufferCard({ wbsId, buffer, calculationMode }: EvmBufferCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          バッファ
          {buffer.status === "CONFIRMED" ? (
            <Badge className={ZONE_BADGES[buffer.zone].className}>{ZONE_BADGES[buffer.zone].label}</Badge>
          ) : (
            <Badge variant="outline">未確定</Badge>
          )}
        </CardTitle>
        <Link href={`/wbs/${wbsId}/buffer`} className="text-sm underline">
          バッファ計画
        </Link>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {buffer.status === "CONFIRMED" ? (
          <ConfirmedContent buffer={buffer} calculationMode={calculationMode} />
        ) : (
          <p className="text-muted-foreground">バッファ計画が確定していないため、消化の状況は表示しません。</p>
        )}
      </CardContent>
    </Card>
  );
}

function ConfirmedContent({ buffer, calculationMode }: { buffer: ConfirmedBuffer; calculationMode: EvmCalculationMode }) {
  const formatValue = (value: number) => formatEvmValue(value, calculationMode);
  const bars = [
    { label: "消化率", value: buffer.consumptionPct, color: "bg-red-400" },
    { label: "出来高率", value: buffer.progressPct, color: "bg-blue-500" },
  ];

  return (
    <>
      {bars.map((bar) => (
        <div key={bar.label} className="space-y-1">
          <div className="flex justify-between">
            <span className="text-muted-foreground">{bar.label}</span>
            <span className="font-medium">{bar.value === null ? "—" : `${bar.value.toFixed(1)}%`}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-gray-200">
            <div className={`h-2 rounded-full ${bar.color}`} style={{ width: `${Math.min(bar.value ?? 0, 100)}%` }} />
          </div>
        </div>
      ))}
      <p>
        {`残り ${formatValue(buffer.remaining)} / 確保量 ${formatValue(buffer.secured)}（超過による消化 ${formatValue(buffer.overrun)}）`}
      </p>
      <p className="text-xs text-muted-foreground">
        {`消化率が「出来高率 ＋ ${buffer.healthyMarginPt}pt」以下なら健全、「出来高率 ＋ ${buffer.criticalMarginPt}pt」以下なら注意、それを超えるか 100% 以上なら危険です。超過は AC − EV で、マイナスのときは 0 とします。`}
      </p>
    </>
  );
}
