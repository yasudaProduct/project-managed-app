"use client";

import { addBufferItem, updateBufferItem } from "@/app/wbs/[id]/actions/buffer-actions";
import type { BufferItemDto, BufferItemInput } from "@/applications/buffer/buffer-plan-dto";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BUFFER_ITEM_TYPE_LABELS, type BufferItemType, type BufferProbabilityPcts } from "@/types/buffer";
import { RatioBufferItemForm } from "./ratio-buffer-item-form";
import { RiskBufferItemForm } from "./risk-buffer-item-form";
import { runBufferAction } from "./run-buffer-action";

/** 登録する種別か、編集する明細 */
export type BufferItemDialogTarget = BufferItemType | BufferItemDto;

type BufferItemDialogProps = {
  wbsId: number;
  /** null なら閉じている */
  target: BufferItemDialogTarget | null;
  phases: { id: number; name: string }[];
  probabilityPcts: BufferProbabilityPcts;
  onClose: () => void;
};

/** 明細の登録・編集 */
export function BufferItemDialog({ wbsId, target, phases, probabilityPcts, onClose }: BufferItemDialogProps) {
  const item = typeof target === "object" ? target : null;
  const type = typeof target === "string" ? target : item?.type;

  const save = async (input: BufferItemInput) => {
    const saved = await runBufferAction(
      () => (item ? updateBufferItem(wbsId, item.id, input) : addBufferItem(wbsId, input)),
      item ? "明細を更新しました" : "明細を登録しました"
    );
    if (saved) onClose();
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>{type && `${BUFFER_ITEM_TYPE_LABELS[type]}の明細を${item ? "編集" : "追加"}`}</DialogTitle>
          <DialogDescription>
            {type === "RISK"
              ? "確保量は、発生確率 × 影響工数 で計算します。"
              : "確保量は、対象の基準工数 × 比率 で計算します。"}
          </DialogDescription>
        </DialogHeader>
        {type === "RISK" && (
          <RiskBufferItemForm
            item={item?.type === "RISK" ? item : null}
            probabilityPcts={probabilityPcts}
            onSubmit={save}
            onCancel={onClose}
          />
        )}
        {type === "RATIO" && (
          <RatioBufferItemForm
            item={item?.type === "RATIO" ? item : null}
            phases={phases}
            onSubmit={save}
            onCancel={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
