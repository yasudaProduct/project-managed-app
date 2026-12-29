"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { cancelBufferDrawdown } from "@/features/buffer/actions/buffer-operation-actions";
import { bufferDrawdownCancelFormSchema } from "@/features/buffer/schemas";
import { FormButtons } from "@/components/form/form-buttons";
import { RadioFormField } from "@/components/form/radio-form-field";
import { runAction } from "@/components/form/run-action";
import { TextFormField } from "@/components/form/text-form-field";
import {
  EMPTY_APPROVAL,
  ScopeChangeApprovalFields,
  type ScopeChangeApprovalFormValues,
} from "@/features/plan-change/components/scope-change-approval-fields";
import { Form } from "@/components/ui/form";
import type { BufferDrawnTaskHandling } from "@/types/buffer";

type BufferDrawdownCancelFormValues = {
  reason: string;
  handling: BufferDrawnTaskHandling | "";
  approval: ScopeChangeApprovalFormValues;
};
type BufferDrawdownCancelValues = z.output<typeof bufferDrawdownCancelFormSchema>;

type BufferDrawdownCancelFormProps = {
  wbsId: number;
  planVersion: number;
  /** 取り消す取り崩しの記録のID */
  drawdownEntryId: number;
  onClose: () => void;
};

/** 取り崩しの取り消し：作ったタスクは、削除するか、スコープ変更の記録に付け替えて残す */
export function BufferDrawdownCancelForm({
  wbsId,
  planVersion,
  drawdownEntryId,
  onClose,
}: BufferDrawdownCancelFormProps) {
  const form = useForm<BufferDrawdownCancelFormValues, unknown, BufferDrawdownCancelValues>({
    resolver: zodResolver(bufferDrawdownCancelFormSchema),
    defaultValues: { reason: "", handling: "", approval: EMPTY_APPROVAL },
  });
  const handling = useWatch({ control: form.control, name: "handling" });

  const onSubmit = async ({ reason, ...task }: BufferDrawdownCancelValues) => {
    const input = { planVersion, drawdownEntryId, reason, task };
    if (await runAction(() => cancelBufferDrawdown(wbsId, input), "取り崩しを取り消しました")) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextFormField control={form.control} name="reason" label="取り消しの理由" kind="textarea" />
        <RadioFormField
          control={form.control}
          name="handling"
          label="作ったタスクの扱い"
          options={[
            {
              value: "DELETE",
              label: "タスクを削除する",
              description: "作業が不要になったとき。入力済みの実績は残り、超過として計上されます",
            },
            {
              value: "RECLASSIFY",
              label: "スコープ変更として残す",
              description: "合意した範囲の外の作業だったとき。計画変更の記録に付け替えます",
            },
          ]}
        />
        {handling === "RECLASSIFY" && <ScopeChangeApprovalFields />}
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="取り消す" />
      </form>
    </Form>
  );
}
