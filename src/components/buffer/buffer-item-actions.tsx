import { Pencil, Trash2 } from "lucide-react";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { Button } from "@/components/ui/button";

type PlanningItemActionsProps = {
  item: BufferItemDto;
  onEdit: (item: BufferItemDto) => void;
  onDelete: (item: BufferItemDto) => void;
};

/** 計画中の明細の操作（編集・削除） */
export function PlanningItemActions({ item, onEdit, onDelete }: PlanningItemActionsProps) {
  return (
    <>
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
    </>
  );
}

type ConfirmedItemActionsProps = {
  item: BufferItemDto;
  /** 解放できる上限。0h なら解放できない */
  releasableHours: number;
  onReview: (item: Extract<BufferItemDto, { type: "RISK" }>) => void;
  onRelease: (item: BufferItemDto) => void;
};

/** 確定後の明細の操作（リスクの見直し・解放） */
export function ConfirmedItemActions({ item, releasableHours, onReview, onRelease }: ConfirmedItemActionsProps) {
  return (
    <div className="flex gap-1">
      <Button
        variant="outline"
        size="sm"
        className="h-7 px-2"
        aria-label={`${item.title}を解放`}
        disabled={releasableHours <= 0}
        onClick={() => onRelease(item)}
      >
        解放
      </Button>
      {item.type === "RISK" && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2"
          aria-label={`${item.title}を見直す`}
          onClick={() => onReview(item)}
        >
          見直す
        </Button>
      )}
    </div>
  );
}
