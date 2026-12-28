import type { BufferLedgerEntryDto } from "@/applications/buffer/buffer-plan-dto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BUFFER_DRAWDOWN_CAUSE_LABELS,
  BUFFER_LEDGER_ENTRY_TYPE_LABELS,
  BUFFER_RELEASE_DESTINATION_LABELS,
  type BufferDrawnTaskHandling,
} from "@/types/buffer";
import { formatBufferHours, formatYen } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";

type DrawdownEntry = Extract<BufferLedgerEntryDto, { type: "DRAWDOWN" }>;

type BufferHistoryTableProps = {
  history: BufferLedgerEntryDto[];
  /** 取り崩しの取り消し。なければ、操作の列を出さない */
  onCancelDrawdown?: (drawdown: DrawdownEntry) => void;
};

const HANDLING_RESULTS: Record<BufferDrawnTaskHandling, string> = {
  DELETE: "タスクを削除した",
  RECLASSIFY: "スコープ変更として残した",
};

const toYmd = (iso: string) => formatDate(new Date(iso), "YYYY/MM/DD");

/** 記録の対象（明細や作ったタスク）と、その補足。確定と確定の取り消しにはない */
function describeEntry(
  entry: BufferLedgerEntryDto,
  history: BufferLedgerEntryDto[]
): { target: string; note: string } | null {
  switch (entry.type) {
    case "CONFIRM":
    case "CONFIRM_CANCEL":
      return null;
    case "ADDITION":
      return { target: entry.itemTitle, note: `承認：${entry.approver}（${toYmd(entry.approvedOn)}）` };
    case "DRAWDOWN": {
      const cause = BUFFER_DRAWDOWN_CAUSE_LABELS[entry.cause];
      return {
        target: `${entry.taskNo} ${entry.taskName}`,
        note: entry.itemTitle === null ? cause : `${cause}：${entry.itemTitle}`,
      };
    }
    case "DRAWDOWN_CANCEL": {
      const canceled = history.find(
        (other): other is DrawdownEntry => other.type === "DRAWDOWN" && other.id === entry.canceledEntryId
      );
      return {
        target: canceled
          ? `${toYmd(canceled.entryDate)} の取り崩し（${canceled.taskNo} ${canceled.taskName}）`
          : "取り崩し",
        note: HANDLING_RESULTS[entry.taskHandling],
      };
    }
    case "RELEASE":
      return { target: entry.itemTitle, note: BUFFER_RELEASE_DESTINATION_LABELS[entry.destination] };
  }
}

/** 台帳（確定と、確定後の操作の履歴。古い順） */
export function BufferHistoryTable({ history, onCancelDrawdown }: BufferHistoryTableProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>日付</TableHead>
          <TableHead>種類</TableHead>
          <TableHead>内容</TableHead>
          <TableHead className="whitespace-nowrap text-right">工数</TableHead>
          <TableHead className="text-right">金額</TableHead>
          <TableHead>理由</TableHead>
          <TableHead className="whitespace-nowrap">判断者</TableHead>
          {onCancelDrawdown && <TableHead className="w-[100px]">操作</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {history.map((entry) => {
          const description = describeEntry(entry, history);
          const isCanceled = entry.type === "DRAWDOWN" && entry.isCanceled;
          return (
            <TableRow key={entry.id}>
              <TableCell>{toYmd(entry.entryDate)}</TableCell>
              <TableCell className="whitespace-nowrap">{BUFFER_LEDGER_ENTRY_TYPE_LABELS[entry.type]}</TableCell>
              <TableCell>
                {description ? (
                  <>
                    <div>{description.target}</div>
                    <div className="text-xs text-muted-foreground">{description.note}</div>
                    {isCanceled && <Badge variant="outline">取り消し済み</Badge>}
                  </>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell className="text-right">{formatBufferHours(entry.hours)}</TableCell>
              <TableCell className="text-right">{formatYen(entry.amount)}</TableCell>
              <TableCell className="whitespace-pre-wrap">{entry.reason ?? "—"}</TableCell>
              <TableCell>{entry.decidedBy}</TableCell>
              {onCancelDrawdown && (
                <TableCell>
                  {entry.type === "DRAWDOWN" && !entry.isCanceled && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2"
                      aria-label={`${entry.taskNo}の取り崩しを取り消す`}
                      onClick={() => onCancelDrawdown(entry)}
                    >
                      取り消す
                    </Button>
                  )}
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
