"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  WbsImportChangedField,
  WbsImportChangesDto,
  WbsImportManHoursDto,
  WbsImportPreviewDto,
} from "@/types/wbs-import";
import type { WbsSyncMode } from "@/types/wbs-sync-mode";
import { WBS_IMPORT_MODE_LABELS } from "@/utils/wbs-import-labels";

const CHANGED_FIELD_LABELS: Record<WbsImportChangedField, string> = {
  name: "タスク名",
  phase: "工程",
  assignee: "担当者",
  status: "状態",
  progressRate: "進捗率",
  baseline: "基準",
  plan: "予定",
};

const formatHours = (hours: number) => `${Number(hours.toFixed(2))}h`;

const formatManHours = ({ before, after }: WbsImportManHoursDto) => {
  const difference = Number((after - before).toFixed(2));
  return `${formatHours(before)} → ${formatHours(after)}（${difference > 0 ? "+" : ""}${difference}h）`;
};

type Props = {
  mode: WbsSyncMode;
  /** 読み込み中は null */
  preview: WbsImportPreviewDto | null;
  isSubmitting: boolean;
  onClose: () => void;
  onExecute: (confirmedDeletedTaskNos: string[]) => void;
};

/**
 * ExcelのWBSのインポートのプレビュー。
 * 何が変わるか・何が失われるかを確認してから実行する。確認した削除だけを実行側へ渡す。
 */
export function WbsImportPreviewDialog({ mode, preview, isSubmitting, onClose, onExecute }: Props) {
  const [isConfirmed, setIsConfirmed] = useState(false);

  const changes = preview?.changes ?? null;
  const deletedCount = changes?.deleted.length ?? 0;
  const needsConfirmation = mode === "replace" || deletedCount > 0;
  const canExecute = changes !== null && (!needsConfirmation || isConfirmed) && !isSubmitting;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>WBSをインポート（{WBS_IMPORT_MODE_LABELS[mode]}）</DialogTitle>
          <DialogDescription>
            ExcelのWBSを取り込むと、次のように変わります。実行するまでは何も変わりません。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto text-sm">
          {!preview && (
            <p className="flex items-center gap-2 py-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              ExcelのWBSを確認しています...
            </p>
          )}
          {preview && preview.validationErrors.length > 0 && (
            <ValidationErrors errors={preview.validationErrors} />
          )}
          {changes && <Changes changes={changes} />}
        </div>

        {changes && needsConfirmation && (
          <div className="flex items-center gap-2 border-t pt-4">
            <Checkbox
              id="confirm-wbs-import"
              checked={isConfirmed}
              onCheckedChange={(checked) => setIsConfirmed(checked === true)}
            />
            <Label htmlFor="confirm-wbs-import">
              {[
                ...(mode === "replace" ? ["失われるもの"] : []),
                ...(deletedCount > 0 ? [`${deletedCount}件のタスクを削除すること`] : []),
              ].join("と、")}
              を確認しました
            </Label>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            キャンセル
          </Button>
          <Button
            variant={mode === "replace" ? "destructive" : "default"}
            disabled={!canExecute}
            onClick={() => onExecute(changes?.deleted.map((task) => task.taskNo) ?? [])}
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "replace" ? "洗い替えを実行" : "インポートを実行"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ValidationErrors({ errors }: { errors: WbsImportPreviewDto["validationErrors"] }) {
  return (
    <div className="space-y-2">
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>取り込めない行があるため、インポートできません</AlertTitle>
        <AlertDescription>Excelを直すか、工程・担当者をWBSに登録してから、もう一度確認してください。</AlertDescription>
      </Alert>
      <PreviewTable headers={["Excelの行", "タスクNo", "理由"]}>
        {errors.map((error, index) => (
          <TableRow key={index}>
            <TableCell>{error.rowNumber ?? "—"}</TableCell>
            <TableCell>{error.taskNo}</TableCell>
            <TableCell>{error.message}</TableCell>
          </TableRow>
        ))}
      </PreviewTable>
    </div>
  );
}

function Changes({ changes }: { changes: WbsImportChangesDto }) {
  const { summary, replaceImpact, renumberedTasks, irregularTaskNos, added, changed, deleted } = changes;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Badge variant="outline">追加 {summary.addedCount}件</Badge>
        <Badge variant="outline">変更 {summary.changedCount}件</Badge>
        <Badge variant={summary.deletedCount > 0 ? "destructive" : "outline"}>
          削除 {summary.deletedCount}件
        </Badge>
        <Badge variant="outline">変更なし {summary.unchangedCount}件</Badge>
      </div>
      <div className="space-y-1">
        <div>
          <span className="text-muted-foreground">予定工数</span> {formatManHours(changes.plannedManHours)}
        </div>
        <div>
          <span className="text-muted-foreground">基準工数</span> {formatManHours(changes.baselineManHours)}
        </div>
      </div>

      {replaceImpact && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            洗い替えは、{replaceImpact.taskCount}件のタスクをすべて削除して作り直します
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc space-y-1 pl-5">
              <li>タスクの依存関係（{replaceImpact.dependencyCount}件）が消えます</li>
              <li>
                作業実績（{replaceImpact.workRecordCount}件）とタスクの紐付けが外れます。月報を取り込み直すと、タスクNoで紐付け直されます
              </li>
              <li>進捗スナップショットがすべて削除され、過去の日付のEVMを再現できなくなります</li>
              <li>タスクのIDが変わり、タスクを直接開くリンクなどが無効になります</li>
            </ul>
            <p className="mt-2">タスクを残したまま取り込む場合は、差分のインポートを使ってください。</p>
          </AlertDescription>
        </Alert>
      )}

      {renumberedTasks.length > 0 && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>タスクNoを付け替えた可能性があります</AlertTitle>
          <AlertDescription>
            <p>
              名前と工程が同じで、タスクNoだけが違います。このまま取り込むと「削除＋追加」になり、作業実績や依存関係は新しいタスクに引き継がれません。
            </p>
            <ul className="mt-1 list-disc pl-5">
              {renumberedTasks.map((task) => (
                <li key={task.deletedTaskNo}>
                  {task.deletedTaskNo} → {task.addedTaskNo}（{task.name}）
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {irregularTaskNos.length > 0 && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>形式から外れるタスクNoが{irregularTaskNos.length}件あります</AlertTitle>
          <AlertDescription>
            <p>「工程コード-4桁の連番」（例：D1-0001）ではありません。このままでも取り込めます。</p>
            <p className="break-all">{irregularTaskNos.join("、")}</p>
          </AlertDescription>
        </Alert>
      )}

      {deleted.length > 0 && (
        <Section title="削除されるタスク" note="Excelにないため削除されます。">
          <PreviewTable headers={["タスクNo", "タスク名", "工程", "工数", "注意"]}>
            {deleted.map((task) => (
              <TableRow key={task.taskNo}>
                <TaskCells task={task} />
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {task.workRecordHours > 0 && (
                      <Badge variant="destructive">実績 {formatHours(task.workRecordHours)}</Badge>
                    )}
                    {task.hasDependencies && <Badge variant="destructive">依存関係あり</Badge>}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </PreviewTable>
        </Section>
      )}

      {changed.length > 0 && (
        <Section title="変更されるタスク" note="画面で編集した内容も、Excelの値で上書きされます。">
          <PreviewTable headers={["タスクNo", "タスク名", "工程", "工数", "変わる項目"]}>
            {changed.map((task) => (
              <TableRow key={task.taskNo}>
                <TaskCells task={task} />
                <TableCell>
                  {task.changedFields.map((field) => CHANGED_FIELD_LABELS[field]).join("、")}
                </TableCell>
              </TableRow>
            ))}
          </PreviewTable>
        </Section>
      )}

      {added.length > 0 && (
        <Section title="追加されるタスク">
          <PreviewTable headers={["タスクNo", "タスク名", "工程", "工数", "注意"]}>
            {added.map((task) => (
              <TableRow key={task.taskNo}>
                <TaskCells task={task} />
                <TableCell>
                  {task.isRevived && <Badge variant="outline">削除済みから復活</Badge>}
                </TableCell>
              </TableRow>
            ))}
          </PreviewTable>
        </Section>
      )}
    </>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {children}
    </section>
  );
}

function PreviewTable({ headers, children }: { headers: string[]; children: ReactNode }) {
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

function TaskCells({
  task,
}: {
  task: { taskNo: string; name: string; phaseName: string | null; plannedManHours: number };
}) {
  return (
    <>
      <TableCell className="whitespace-nowrap">{task.taskNo}</TableCell>
      <TableCell>{task.name}</TableCell>
      <TableCell>{task.phaseName ?? "—"}</TableCell>
      <TableCell className="whitespace-nowrap">{formatHours(task.plannedManHours)}</TableCell>
    </>
  );
}
