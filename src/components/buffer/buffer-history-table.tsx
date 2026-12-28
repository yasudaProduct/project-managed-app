import type { BufferLedgerEntryDto } from "@/applications/buffer/buffer-plan-dto";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BUFFER_LEDGER_ENTRY_TYPE_LABELS } from "@/types/buffer";
import { formatBufferHours, formatYen } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";

/** 台帳（確定・取り消しなどの履歴。古い順） */
export function BufferHistoryTable({ history }: { history: BufferLedgerEntryDto[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>日付</TableHead>
          <TableHead>種類</TableHead>
          <TableHead className="text-right">工数</TableHead>
          <TableHead className="text-right">金額</TableHead>
          <TableHead>理由</TableHead>
          <TableHead>判断者</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {history.map((entry) => (
          <TableRow key={entry.id}>
            <TableCell>{formatDate(new Date(entry.entryDate), "YYYY/MM/DD")}</TableCell>
            <TableCell>{BUFFER_LEDGER_ENTRY_TYPE_LABELS[entry.type]}</TableCell>
            <TableCell className="text-right">{formatBufferHours(entry.hours)}</TableCell>
            <TableCell className="text-right">{formatYen(entry.amount)}</TableCell>
            <TableCell className="whitespace-pre-wrap">{entry.reason ?? "—"}</TableCell>
            <TableCell>{entry.decidedBy}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
