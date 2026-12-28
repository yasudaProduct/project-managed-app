"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { cancelBufferConfirmation } from "@/app/wbs/[id]/actions/buffer-actions";
import { cancelReasonSchema } from "@/app/wbs/[id]/buffer/schemas";
import { FormButtons } from "@/components/form/form-buttons";
import { TextFormField } from "@/components/form/text-form-field";
import { runAction } from "@/components/form/run-action";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";

type BufferCancelConfirmationDialogProps = {
  wbsId: number;
  isOpen: boolean;
  onClose: () => void;
};

/** 確定の取り消し（入力ミスの訂正用。理由は台帳に残る） */
export function BufferCancelConfirmationDialog({ wbsId, isOpen, onClose }: BufferCancelConfirmationDialogProps) {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>確定の取り消し</DialogTitle>
          <DialogDescription>
            計画中に戻り、明細を変更できるようになります。確定のときに設定したタスクの基準は、そのまま残ります。
          </DialogDescription>
        </DialogHeader>
        <CancelForm wbsId={wbsId} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function CancelForm({ wbsId, onClose }: { wbsId: number; onClose: () => void }) {
  const form = useForm<z.infer<typeof cancelReasonSchema>>({
    resolver: zodResolver(cancelReasonSchema),
    defaultValues: { reason: "" },
  });

  const onSubmit = async ({ reason }: z.infer<typeof cancelReasonSchema>) => {
    if (await runAction(() => cancelBufferConfirmation(wbsId, reason), "確定を取り消しました")) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextFormField control={form.control} name="reason" label="取り消しの理由" kind="textarea" />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="取り消す" />
      </form>
    </Form>
  );
}
