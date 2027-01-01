"use client";

import { useState } from "react";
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
import { TableCell, TableRow } from "@/components/ui/table";
import type { WbsImportChangesDto, WbsImportPreviewDto } from "@/types/wbs-import";
import type { WbsSyncMode } from "@/types/wbs-sync-mode";
import { WBS_IMPORT_MODE_LABELS } from "../utils/wbs-import-labels";
import { ConfirmedWbsImportForm } from "./confirmed-wbs-import-form";
import {
  DeletionWarnings,
  formatChangedFields,
  formatManHours,
  IrregularTaskNosAlert,
  PreviewTable,
  RenumberedTasksAlert,
  Section,
  TaskCells,
  type ConfirmedWbsImport,
} from "./wbs-import-preview-parts";

type Props = {
  mode: WbsSyncMode;
  /** 読み込み中は null */
  preview: WbsImportPreviewDto | null;
  isSubmitting: boolean;
  onClose: () => void;
  onExecute: (confirmed: ConfirmedWbsImport) => void;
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

        {preview?.confirmedChanges ? (
          <ConfirmedWbsImportForm
            changes={preview.confirmedChanges}
            isSubmitting={isSubmitting}
            onClose={onClose}
            onExecute={onExecute}
          />
        ) : (
          <>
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
                onClick={() => onExecute({ confirmedDeletedTaskNos: changes?.deleted.map((task) => task.taskNo) ?? [] })}
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "replace" ? "洗い替えを実行" : "インポートを実行"}
              </Button>
            </DialogFooter>
          </>
        )}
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

      <RenumberedTasksAlert tasks={renumberedTasks} />
      <IrregularTaskNosAlert taskNos={irregularTaskNos} />

      {deleted.length > 0 && (
        <Section title="削除されるタスク" note="Excelにないため削除されます。">
          <PreviewTable headers={["タスクNo", "タスク名", "工程", "工数", "注意"]}>
            {deleted.map((task) => (
              <TableRow key={task.taskNo}>
                <TaskCells task={task} />
                <TableCell>
                  <DeletionWarnings task={task} />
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
                <TableCell>{formatChangedFields(task.changedFields)}</TableCell>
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
