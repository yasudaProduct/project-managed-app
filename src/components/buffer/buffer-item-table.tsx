import { Pencil, Trash2 } from "lucide-react";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BUFFER_ITEM_TYPE_LABELS, BUFFER_PROBABILITY_LEVEL_LABELS } from "@/types/buffer";
import { formatBufferHours } from "@/utils/buffer-format";

type BufferItemTableProps = {
  items: BufferItemDto[];
  /** 確保量の合計 */
  securedHours: number;
  /** 明細を変更できるか（計画中だけ） */
  isEditable: boolean;
  onEdit: (item: BufferItemDto) => void;
  onDelete: (item: BufferItemDto) => void;
};

/** 算定の式と根拠 */
function describeCalculation(item: BufferItemDto): { formula: string; reasons: string[] } {
  if (item.type === "RISK") {
    return {
      formula: `${BUFFER_PROBABILITY_LEVEL_LABELS[item.probabilityLevel]} ${item.probabilityPct}% × ${formatBufferHours(item.impactHours)}`,
      reasons: [`影響工数：${item.impactBreakdown}`, `発生確率：${item.probabilityReason}`],
    };
  }
  return {
    formula: `${item.phaseName ?? "WBS全体"} ${formatBufferHours(item.targetHours)} × ${item.ratioPct}%`,
    reasons: [`比率：${item.ratioReason}`],
  };
}

export function BufferItemTable({ items, securedHours, isEditable, onEdit, onDelete }: BufferItemTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[80px]">種別</TableHead>
          <TableHead>内容</TableHead>
          <TableHead>算定と根拠</TableHead>
          <TableHead className="w-[100px] text-right">確保量</TableHead>
          <TableHead>不要になる条件</TableHead>
          {isEditable && <TableHead className="w-[100px]">操作</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.length === 0 && (
          <TableRow>
            <TableCell colSpan={isEditable ? 6 : 5} className="py-8 text-center text-muted-foreground">
              明細がありません。「リスクを追加」か「比率を追加」から登録してください。
            </TableCell>
          </TableRow>
        )}
        {items.map((item) => {
          const { formula, reasons } = describeCalculation(item);
          return (
            <TableRow key={item.id}>
              <TableCell>
                <Badge variant="secondary">{BUFFER_ITEM_TYPE_LABELS[item.type]}</Badge>
              </TableCell>
              <TableCell>
                <div className="font-medium">{item.title}</div>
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
              <TableCell>{item.releaseCondition ?? "—"}</TableCell>
              {isEditable && (
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    aria-label={`${item.title}を編集`}
                    title="編集"
                    onClick={() => onEdit(item)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-red-600"
                    aria-label={`${item.title}を削除`}
                    title="削除"
                    onClick={() => onDelete(item)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
      {items.length > 0 && (
        <TableFooter>
          <TableRow>
            <TableCell colSpan={3}>合計</TableCell>
            <TableCell className="text-right">{formatBufferHours(securedHours)}</TableCell>
            <TableCell colSpan={isEditable ? 2 : 1} />
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}
