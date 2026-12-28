import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { WbsImportOptions } from "@/applications/wbs-sync/iwbs-sync-application-service";
import type {
  WbsImportChangedField,
  WbsImportDeletedTaskDto,
  WbsImportManHoursDto,
  WbsImportRenumberedTaskDto,
  WbsImportTaskDto,
} from "@/types/wbs-import";

/** ExcelのWBSのインポートのプレビューで、確定前と確定後に共用する部品 */

/** 実行側へ渡す、プレビューで確認した内容。decision はバッファ計画の確定後だけ */
export type ConfirmedWbsImport = Required<Pick<WbsImportOptions, "confirmedDeletedTaskNos">> &
  Pick<WbsImportOptions, "decision">;

const CHANGED_FIELD_LABELS: Record<WbsImportChangedField, string> = {
  name: "タスク名",
  phase: "工程",
  assignee: "担当者",
  status: "状態",
  progressRate: "進捗率",
  baseline: "基準",
  plan: "予定",
};

export const formatHours = (hours: number) => `${Number(hours.toFixed(2))}h`;

export const formatManHours = ({ before, after }: WbsImportManHoursDto) => {
  const difference = Number((after - before).toFixed(2));
  return `${formatHours(before)} → ${formatHours(after)}（${difference > 0 ? "+" : ""}${difference}h）`;
};

export const formatChangedFields = (fields: ReadonlyArray<WbsImportChangedField>) =>
  fields.map((field) => CHANGED_FIELD_LABELS[field]).join("、");

export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

export function PreviewTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="max-h-60 overflow-y-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {headers.map((header) => (
              <TableHead key={header}>{header}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export function TaskCells({ task }: { task: WbsImportTaskDto }) {
  return (
    <>
      <TableCell className="whitespace-nowrap">{task.taskNo}</TableCell>
      <TableCell>{task.name}</TableCell>
      <TableCell>{task.phaseName ?? "—"}</TableCell>
      <TableCell className="whitespace-nowrap">{formatHours(task.plannedManHours)}</TableCell>
    </>
  );
}

/** 削除すると失われるつながり（作業実績・依存関係） */
export function DeletionWarnings({ task }: { task: WbsImportDeletedTaskDto }) {
  return (
    <div className="flex flex-wrap gap-1">
      {task.workRecordHours > 0 && (
        <Badge variant="destructive">実績 {formatHours(task.workRecordHours)}</Badge>
      )}
      {task.hasDependencies && <Badge variant="destructive">依存関係あり</Badge>}
    </div>
  );
}

export function RenumberedTasksAlert({ tasks }: { tasks: ReadonlyArray<WbsImportRenumberedTaskDto> }) {
  if (tasks.length === 0) return null;
  return (
    <Alert>
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>タスクNoを付け替えた可能性があります</AlertTitle>
      <AlertDescription>
        <p>
          名前と工程が同じで、タスクNoだけが違います。このまま取り込むと「削除＋追加」になり、作業実績や依存関係は新しいタスクに引き継がれません。
        </p>
        <ul className="mt-1 list-disc pl-5">
          {tasks.map((task) => (
            <li key={task.deletedTaskNo}>
              {task.deletedTaskNo} → {task.addedTaskNo}（{task.name}）
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

export function IrregularTaskNosAlert({ taskNos }: { taskNos: ReadonlyArray<string> }) {
  if (taskNos.length === 0) return null;
  return (
    <Alert>
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>形式から外れるタスクNoが{taskNos.length}件あります</AlertTitle>
      <AlertDescription>
        <p>「工程コード-4桁の連番」（例：D1-0001）ではありません。このままでも取り込めます。</p>
        <p className="break-all">{taskNos.join("、")}</p>
      </AlertDescription>
    </Alert>
  );
}
