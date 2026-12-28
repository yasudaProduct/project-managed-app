"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { reviewBufferRisk } from "@/app/wbs/[id]/actions/buffer-operation-actions";
import { bufferRiskReviewFormSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { RadioFormField } from "@/components/form/radio-form-field";
import { runAction } from "@/components/form/run-action";
import { Form } from "@/components/ui/form";
import { BUFFER_RISK_STATUSES, BUFFER_RISK_STATUS_LABELS, type BufferProbabilityPcts } from "@/types/buffer";
import { toProbabilityOptions } from "./risk-buffer-item-fields";

type BufferRiskReviewFormProps = {
  wbsId: number;
  planVersion: number;
  item: Extract<BufferItemDto, { type: "RISK" }>;
  probabilityPcts: BufferProbabilityPcts;
  onClose: () => void;
};

/** 見直し：リスクの状態と現在の発生確率を更新する */
export function BufferRiskReviewForm({ wbsId, planVersion, item, probabilityPcts, onClose }: BufferRiskReviewFormProps) {
  const form = useForm<z.infer<typeof bufferRiskReviewFormSchema>>({
    resolver: zodResolver(bufferRiskReviewFormSchema),
    defaultValues: { status: item.status, probabilityLevel: item.currentProbabilityLevel },
  });
  // 段階を変えなければ今の値を保つので、その段階だけは今の値を示す
  const pcts = { ...probabilityPcts, [item.currentProbabilityLevel]: item.currentProbabilityPct };

  const onSubmit = async (values: z.infer<typeof bufferRiskReviewFormSchema>) => {
    const input = { planVersion, itemId: item.id, ...values };
    if (await runAction(() => reviewBufferRisk(wbsId, input), "リスクを見直しました")) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <RadioFormField
          control={form.control}
          name="status"
          label="状態"
          isInline
          options={BUFFER_RISK_STATUSES.map((status) => ({ value: status, label: BUFFER_RISK_STATUS_LABELS[status] }))}
        />
        <RadioFormField
          control={form.control}
          name="probabilityLevel"
          label="現在の発生確率"
          isInline
          options={toProbabilityOptions(pcts)}
        />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="更新する" />
      </form>
    </Form>
  );
}
