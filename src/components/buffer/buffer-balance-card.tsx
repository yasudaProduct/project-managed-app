import type { BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatBufferHours, formatSignedHours } from "@/utils/buffer-format";
import { SummaryValue } from "./summary-value";

type BufferBalanceCardProps = Pick<BufferOperationsDto, "balance" | "reserve"> & {
  onDrawDown: () => void;
  onAdd: () => void;
};

/** バッファの量と、リザーブ分析（docs/specs/15-buffer.md 7章） */
export function BufferBalanceCard({ balance, reserve, onDrawDown, onAdd }: BufferBalanceCardProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-lg">バッファの状態</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" onClick={onDrawDown}>
            取り崩す
          </Button>
          <Button size="sm" variant="outline" onClick={onAdd}>
            バッファを追加
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
          <SummaryValue label="確保量" value={formatBufferHours(balance.securedHours)} />
          <SummaryValue label="取り崩し累計" value={formatBufferHours(balance.drawnHours)} />
          <SummaryValue label="解放累計" value={formatBufferHours(balance.releasedHours)} />
          <SummaryValue label="未使用の枠" value={formatBufferHours(balance.unusedHours)} />
          <SummaryValue label="現在の超過" value={formatBufferHours(balance.overrunHours)} />
          <SummaryValue
            label="バッファ残"
            value={formatBufferHours(balance.remainingHours)}
            isShort={balance.remainingHours < 0}
          />
        </dl>
        <div className="space-y-3 border-t pt-4">
          <h3 className="font-medium">見直し（リザーブ分析）</h3>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <SummaryValue label="残っている予備" value={formatBufferHours(balance.remainingHours)} />
            <SummaryValue label="残っているリスク" value={formatBufferHours(reserve.requiredHours)} />
            <SummaryValue
              label="差（予備 − リスク）"
              value={formatSignedHours(reserve.differenceHours)}
              isShort={reserve.differenceHours < 0}
            />
          </dl>
          <p className="text-muted-foreground">
            工程の区切りと、リスクがクローズしたときに見直します。マイナスなら予備が足りないため、上位者へのエスカレーションを検討します。予備が多すぎるなら、不要な分を解放します。
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
