import { Button } from "@/components/ui/button";

type FormButtonsProps = {
  isSubmitting: boolean;
  submitLabel: string;
  onCancel: () => void;
};

/** フォームの「キャンセル」と送信ボタン */
export function FormButtons({ isSubmitting, submitLabel, onCancel }: FormButtonsProps) {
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
