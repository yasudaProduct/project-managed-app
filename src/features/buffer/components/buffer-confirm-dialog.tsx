"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { confirmBufferPlan, previewBufferConfirmation } from "@/features/buffer/actions/buffer-actions";
import type { BufferConfirmationPreview } from "@/applications/buffer/buffer-plan-dto";
import { runAction } from "@/components/form/run-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ActionResult } from "@/types/action-result";
import { EVM_BUFFER_COST_METHOD_LABELS } from "@/types/evm-buffer-cost-method";
import { formatBufferAmount, formatBufferHours, formatYen } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";

type BufferConfirmDialogProps = {
  wbsId: number;
  isOpen: boolean;
  onClose: () => void;
};

/** 確定の前に、固定される値と、基準を設定するタスクを確認してもらう（docs/specs/15-buffer.md 6章） */
export function BufferConfirmDialog({ wbsId, isOpen, onClose }: BufferConfirmDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>バッファ計画を確定</DialogTitle>
          <DialogDescription>
            確定すると次の値を固定し、明細は変更できなくなります。取り消せるのは、確定後にバッファの操作を記録するまでです。
          </DialogDescription>
        </DialogHeader>
        <ConfirmationReview wbsId={wbsId} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function ConfirmationReview({ wbsId, onClose }: { wbsId: number; onClose: () => void }) {
  const [preview, setPreview] = useState<ActionResult<BufferConfirmationPreview> | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      setPreview(await previewBufferConfirmation(wbsId));
    } catch {
      setPreview({ success: false, error: "確定する内容の取得に失敗しました" });
    }
  }, [wbsId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (preview === null) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="読み込み中" />
      </div>
    );
  }
  if (!preview.success) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{preview.error}</AlertDescription>
      </Alert>
    );
  }

  const { summary, rateMethod, baselineFills } = preview.data;
  const confirm = async () => {
    setIsSubmitting(true);
    const confirmed = await runAction(() => confirmBufferPlan(wbsId, summary), "バッファ計画を確定しました");
    if (confirmed) {
      onClose();
      return;
    }
    // 確認した後に内容が変わったときは、最新の内容を確認し直してもらう
    await load();
    setIsSubmitting(false);
  };

  return (
    <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">確保量</dt>
        <dd className="font-medium">{formatBufferAmount(summary.securedHours, summary.securedAmount)}</dd>
        <dt className="text-muted-foreground">当初BAC</dt>
        <dd className="font-medium">{formatBufferAmount(summary.initialBacHours, summary.initialBacAmount)}</dd>
        <dt className="text-muted-foreground">換算単価</dt>
        <dd className="font-medium">
          {`${formatYen(summary.hourlyRate)}/h（${EVM_BUFFER_COST_METHOD_LABELS[rateMethod]}）`}
        </dd>
      </dl>

      {baselineFills.length > 0 && (
        <div className="space-y-2">
          <p>{`次の${baselineFills.length}件のタスクは基準が未設定のため、予定の値を基準として設定します。`}</p>
          <div className="max-h-60 overflow-y-auto rounded border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>タスクNo</TableHead>
                  <TableHead>タスク名</TableHead>
                  <TableHead>期間</TableHead>
                  <TableHead className="text-right">工数</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {baselineFills.map((fill) => (
                  <TableRow key={fill.taskId}>
                    <TableCell className="font-mono">{fill.taskNo}</TableCell>
                    <TableCell>{fill.name}</TableCell>
                    <TableCell>
                      {`${formatDate(new Date(fill.startDate), "YYYY/MM/DD")} 〜 ${formatDate(new Date(fill.endDate), "YYYY/MM/DD")}`}
                    </TableCell>
                    <TableCell className="text-right">{formatBufferHours(fill.manHours)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          キャンセル
        </Button>
        <Button type="button" onClick={confirm} disabled={isSubmitting}>
          この内容で確定する
        </Button>
      </div>
    </div>
  );
}
