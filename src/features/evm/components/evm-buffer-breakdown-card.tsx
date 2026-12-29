import type { ReactNode } from "react";
import type { BufferConsumptionBreakdown } from "@/applications/evm/evm-dashboard-dto";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BUFFER_DRAWDOWN_CAUSE_LABELS, BUFFER_RELEASE_DESTINATION_LABELS } from "@/types/buffer";
import type { EvmCalculationMode } from "@/types/evm";
import { formatDate } from "@/utils/date-util";
import { formatEvmValue } from "@/features/evm/utils/evm-format";
import { BreakdownRow } from "./breakdown-row";

type EvmBufferBreakdownCardProps = {
  breakdown: BufferConsumptionBreakdown;
  calculationMode: EvmCalculationMode;
};

/** 消化の内訳（docs/specs/15-buffer.md 9章）。何がバッファを減らしているかを、超過と取り崩しに分けて示す */
export function EvmBufferBreakdownCard({ breakdown, calculationMode }: EvmBufferBreakdownCardProps) {
  const { overrun, drawdown, releases } = breakdown;
  const formatValue = (value: number) => formatEvmValue(value, calculationMode);
  const isConsumed = overrun.phases.length > 0 || drawdown.total > 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">消化の内訳</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {isConsumed ? (
          <>
            <BreakdownRow label="超過（AC − EV）" value={formatValue(overrun.total)} />
            {overrun.phases.length > 0 && (
              <Details>
                {overrun.phases.map(({ key, name, value }) => (
                  <BreakdownRow key={key} label={name} value={formatValue(value)} />
                ))}
                {overrun.total === 0 && <p>全体では予算内のため、超過は 0 とします。</p>}
              </Details>
            )}
            <BreakdownRow label="取り崩し" value={formatValue(drawdown.total)} />
            {drawdown.total > 0 && (
              <Details>
                {drawdown.risks.map(({ itemId, title, value }) => (
                  <BreakdownRow
                    key={itemId}
                    label={`${BUFFER_DRAWDOWN_CAUSE_LABELS.RISK_OCCURRENCE}：${title}`}
                    value={formatValue(value)}
                  />
                ))}
                {drawdown.omission > 0 && (
                  <BreakdownRow label={BUFFER_DRAWDOWN_CAUSE_LABELS.OMISSION} value={formatValue(drawdown.omission)} />
                )}
              </Details>
            )}
            <div className="border-t pt-2 font-semibold">
              <BreakdownRow label="消化量の合計" value={formatValue(overrun.total + drawdown.total)} />
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">まだ消化していません。</p>
        )}
        {releases.length > 0 && (
          <div className="space-y-1 pt-2">
            <p>解放（消化には数えません）</p>
            <Details>
              {releases.map(({ id, entryDate, itemTitle, destination, reason, value }) => (
                <div key={id}>
                  <BreakdownRow
                    label={`${formatDate(new Date(entryDate), "YYYY/MM/DD")} ${itemTitle}（${BUFFER_RELEASE_DESTINATION_LABELS[destination]}）`}
                    value={formatValue(value)}
                  />
                  <p>{`理由：${reason}`}</p>
                </div>
              ))}
            </Details>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Details({ children }: { children: ReactNode }) {
  return <div className="space-y-1 border-l pl-3 text-xs text-muted-foreground">{children}</div>;
}
