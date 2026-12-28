import type { ReactNode } from "react";
import type { BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BUFFER_ITEM_TYPE_LABELS,
  BUFFER_PROBABILITY_LEVEL_LABELS,
  BUFFER_RISK_STATUS_LABELS,
  type BufferProbabilityLevel,
} from "@/types/buffer";
import { formatBufferHours } from "@/utils/buffer-format";

type BufferItemTableProps = {
  items: BufferItemDto[];
  /** 確保量の合計 */
  securedHours: number;
  /** 確定後の量（解放済み・現在の必要量）。計画中は null */
  operations: Pick<BufferOperationsDto, "items" | "balance" | "reserve"> | null;
  /** 明細ごとの操作。なければ、操作の列を出さない */
  renderActions?: (item: BufferItemDto) => ReactNode;
};

function describeRisk(level: BufferProbabilityLevel, pct: number, impactHours: number): string {
  return `${BUFFER_PROBABILITY_LEVEL_LABELS[level]} ${pct}% × ${formatBufferHours(impactHours)}`;
}

/** 算定の式と根拠 */
function describeCalculation(item: BufferItemDto): { formula: string; reasons: string[] } {
  if (item.type === "RISK") {
    return {
      formula: describeRisk(item.probabilityLevel, item.probabilityPct, item.impactHours),
      reasons: [`影響工数：${item.impactBreakdown}`, `発生確率：${item.probabilityReason}`],
    };
  }
  const target = item.scopeChangeId === null ? (item.phaseName ?? "WBS全体") : "スコープ変更で増えた範囲";
  return {
    formula: `${target} ${formatBufferHours(item.targetHours)} × ${item.ratioPct}%`,
    reasons: [`比率：${item.ratioReason}`],
  };
}

/** バッファの明細の一覧 */
export function BufferItemTable({ items, securedHours, operations, renderActions }: BufferItemTableProps) {
  const columnCount = 5 + (operations ? 2 : 0) + (renderActions ? 1 : 0);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[80px]">種別</TableHead>
          <TableHead>内容</TableHead>
          <TableHead>算定と根拠</TableHead>
          <TableHead className="w-[100px] text-right">確保量</TableHead>
          {operations && (
            <>
              <TableHead className="w-[100px] text-right">解放済み</TableHead>
              <TableHead className="w-[130px] text-right">現在の必要量</TableHead>
            </>
          )}
          <TableHead className="whitespace-nowrap">不要になる条件</TableHead>
          {renderActions && <TableHead className="w-[100px]">操作</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.length === 0 && (
          <TableRow>
            <TableCell colSpan={columnCount} className="py-8 text-center text-muted-foreground">
              明細がありません。「リスクを追加」か「比率を追加」から登録してください。
            </TableCell>
          </TableRow>
        )}
        {items.map((item) => {
          const { formula, reasons } = describeCalculation(item);
          const current = operations?.items.find(({ itemId }) => itemId === item.id);
          return (
            <TableRow key={item.id}>
              <TableCell>
                <Badge variant="secondary">{BUFFER_ITEM_TYPE_LABELS[item.type]}</Badge>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.title}</span>
                  {operations && item.type === "RISK" && (
                    <Badge variant={item.status === "OCCURRED" ? "destructive" : "outline"}>
                      {BUFFER_RISK_STATUS_LABELS[item.status]}
                    </Badge>
                  )}
                  {item.origin === "ADDITION" && <Badge variant="outline">追加</Badge>}
                </div>
                {item.type === "RISK" && (
                  <div className="whitespace-pre-wrap text-xs text-muted-foreground">{item.riskDescription}</div>
                )}
              </TableCell>
              <TableCell>
                <div>{formula}</div>
                {reasons.map((reason) => (
                  <div key={reason} className="whitespace-pre-wrap text-xs text-muted-foreground">
                    {reason}
                  </div>
                ))}
              </TableCell>
              <TableCell className="text-right font-medium">{formatBufferHours(item.securedHours)}</TableCell>
              {operations && (
                <>
                  <TableCell className="text-right">{formatBufferHours(current?.releasedHours ?? 0)}</TableCell>
                  <TableCell className="text-right">
                    <div>{formatBufferHours(current?.requiredHours ?? 0)}</div>
                    {item.type === "RISK" && item.status === "OPEN" && (
                      <div className="text-xs text-muted-foreground">
                        {describeRisk(item.currentProbabilityLevel, item.currentProbabilityPct, item.impactHours)}
                      </div>
                    )}
                  </TableCell>
                </>
              )}
              <TableCell>{item.releaseCondition || "—"}</TableCell>
              {renderActions && <TableCell>{renderActions(item)}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
      {items.length > 0 && (
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>合計</TableCell>
            <TableCell className="text-right">{formatBufferHours(securedHours)}</TableCell>
            {operations && (
              <>
                <TableCell className="text-right">{formatBufferHours(operations.balance.releasedHours)}</TableCell>
                <TableCell className="text-right">{formatBufferHours(operations.reserve.requiredHours)}</TableCell>
              </>
            )}
            <TableCell colSpan={renderActions ? 2 : 1} />
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}
