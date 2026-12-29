import Link from "next/link";
import { BufferStatusBadge } from "@/features/buffer/components/buffer-status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBufferHours } from "@/utils/buffer-format";
import { formatEvmValue } from "@/features/evm/utils/evm-format";
import type { EvmBufferStatus } from "@/applications/evm/evm-dashboard-dto";
import type { EvmCalculationMode } from "@/types/evm";

type EvmBufferCardProps = {
  wbsId: number;
  buffer: EvmBufferStatus;
  calculationMode: EvmCalculationMode;
  /** スコープ変更で増えた工数のうち、バッファを追加した記録がない分 */
  unbufferedScopeHours?: number;
};

type ConfirmedBuffer = Extract<EvmBufferStatus, { status: "CONFIRMED" }>;

/**
 * バッファの消化と判定（docs/specs/15-buffer.md 9章）。
 * バッファの減り方（消化率）が作業の進み方（出来高率）より速くないかと、最後まで足りるか（着地見込み）を示す。
 */
export function EvmBufferCard({ wbsId, buffer, calculationMode, unbufferedScopeHours = 0 }: EvmBufferCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          バッファ
          <BufferStatusBadge buffer={buffer} />
        </CardTitle>
        <Link href={`/wbs/${wbsId}/buffer`} className="text-sm underline">
          バッファ計画
        </Link>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {buffer.status === "CONFIRMED" ? (
          <>
            <ConfirmedContent buffer={buffer} calculationMode={calculationMode} />
            {unbufferedScopeHours > 0 && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                {`スコープ変更で BAC が ${formatBufferHours(unbufferedScopeHours)} 増えています（バッファを追加した記録がない分）。追加した範囲のバッファを足していない場合、判定は厳しめに出ます。`}
              </p>
            )}
          </>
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
      <Forecast remaining={buffer.forecastRemaining} formatValue={formatValue} />
      <p className="text-xs text-muted-foreground">
        {`消化率が「出来高率 ＋ ${buffer.healthyMarginPt}pt」以下なら健全、「出来高率 ＋ ${buffer.criticalMarginPt}pt」以下なら注意、それを超えるか 100% 以上なら危険です。超過は AC − EV で、マイナスのときは 0 とします。`}
      </p>
    </>
  );
}

/** 着地見込み。未使用の枠から、EAC が BAC を超える見込みの分を引いた値 */
function Forecast({ remaining, formatValue }: { remaining: number | null; formatValue: (value: number) => string }) {
  if (remaining === null) {
    return (
      <p className="text-muted-foreground">完了時のバッファ残見込みは、出来高がまだないため計算できません。</p>
    );
  }
  return (
    <>
      <p>{`完了時のバッファ残見込み ${formatValue(remaining)}`}</p>
      {remaining < 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            今の効率のままでは、完了までにバッファが足りなくなる見込みです。上位者へのエスカレーションを検討してください。
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
