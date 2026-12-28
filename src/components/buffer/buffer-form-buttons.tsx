import { Button } from "@/components/ui/button";

type BufferFormButtonsProps = {
  isSubmitting: boolean;
  submitLabel: string;
  onCancel: () => void;
};

/** ダイアログ内のフォームの「キャンセル」と送信ボタン */
export function BufferFormButtons({ isSubmitting, submitLabel, onCancel }: BufferFormButtonsProps) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
        キャンセル
      </Button>
      <Button type="submit" disabled={isSubmitting}>
        {submitLabel}
      </Button>
    </div>
  );
}
