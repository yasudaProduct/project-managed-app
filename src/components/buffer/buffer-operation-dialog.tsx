"use client";

import type { ReactNode } from "react";
import type { BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import type { BufferItemDto, BufferLedgerEntryDto, BufferPlanDto } from "@/applications/buffer/buffer-plan-dto";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BUFFER_RELEASE_DESTINATION_LABELS } from "@/types/buffer";
import { formatBufferHours } from "@/utils/buffer-format";
import { BufferAdditionForm } from "./buffer-addition-form";
import { BufferDrawdownCancelForm } from "./buffer-drawdown-cancel-form";
import { BufferDrawdownForm } from "./buffer-drawdown-form";
import { BufferReleaseForm } from "./buffer-release-form";
import { BufferRiskReviewForm } from "./buffer-risk-review-form";

/** 行う操作と、その対象 */
export type BufferOperation =
  | { type: "ADDITION"; scopeChangeId: number | null }
  | { type: "DRAWDOWN" }
  | { type: "DRAWDOWN_CANCEL"; drawdown: Extract<BufferLedgerEntryDto, { type: "DRAWDOWN" }> }
  | { type: "RELEASE"; item: BufferItemDto }
  | { type: "REVIEW"; item: Extract<BufferItemDto, { type: "RISK" }> };

type BufferOperationDialogProps = {
  wbsId: number;
  /** null なら閉じている */
  operation: BufferOperation | null;
  operations: BufferOperationsDto;
  plan: BufferPlanDto;
  phases: { id: number; name: string }[];
  onClose: () => void;
};

/** 確定後のバッファの操作の入力（docs/specs/15-buffer.md 7章） */
export function BufferOperationDialog({ operation, onClose, ...context }: BufferOperationDialogProps) {
  const content = operation && createContent(operation, { ...context, onClose });

  return (
    <Dialog open={operation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>{content?.title}</DialogTitle>
          <DialogDescription>{content?.description}</DialogDescription>
        </DialogHeader>
        {content?.form}
      </DialogContent>
    </Dialog>
  );
}

function createContent(
  operation: BufferOperation,
  { wbsId, operations, plan, phases, onClose }: Omit<BufferOperationDialogProps, "operation">
): { title: string; description: string; form: ReactNode } {
  const common = { wbsId, planVersion: operations.planVersion, onClose };
  switch (operation.type) {
    case "ADDITION":
      return {
        title: "バッファの追加",
        description: "決裁を変更して承認を得てから、根拠つきの新しい明細として登録します。今ある明細は変わりません。",
        form: (
          <BufferAdditionForm
            wbsId={wbsId}
            operations={operations}
            initialScopeChangeId={operation.scopeChangeId}
            phases={phases}
            probabilityPcts={plan.probabilityPcts}
            onClose={onClose}
          />
        ),
      };
    case "DRAWDOWN":
      return {
        title: "バッファの取り崩し",
        description: "これから行う作業のタスクを作り、その工数をバッファから移します。すでに起きた超過の穴埋めには使いません。",
        form: <BufferDrawdownForm wbsId={wbsId} operations={operations} items={plan.items} onClose={onClose} />,
      };
    case "DRAWDOWN_CANCEL": {
      const { id, taskNo, taskName, hours } = operation.drawdown;
      return {
        title: "取り崩しの取り消し",
        description: `${taskNo} ${taskName}（${formatBufferHours(hours)}）の取り崩しを取り消し、その分をバッファに戻します。履歴には、取り消しの記録が残ります。`,
        form: <BufferDrawdownCancelForm {...common} drawdownEntryId={id} />,
      };
    }
    case "RELEASE":
      return {
        title: "バッファの解放",
        description: `「${operation.item.title}」のうち、不要になった分を落とします。行き先は「${BUFFER_RELEASE_DESTINATION_LABELS.PROFIT_FORECAST}」です。取り消しはできません。`,
        form: (
          <BufferReleaseForm
            {...common}
            itemId={operation.item.id}
            releasableHours={operations.items.find(({ itemId }) => itemId === operation.item.id)?.releasableHours ?? 0}
          />
        ),
      };
    case "REVIEW":
      return {
        title: "リスクの見直し",
        description: `「${operation.item.title}」の今の状態に合わせて、現在の必要量を計算し直します。確保量は変わりません。不要になった分は、解放で落とします。`,
        form: <BufferRiskReviewForm {...common} item={operation.item} probabilityPcts={plan.probabilityPcts} />,
      };
  }
}
