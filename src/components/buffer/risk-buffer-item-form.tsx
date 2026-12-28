"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { riskBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { Form } from "@/components/ui/form";
import type { BufferProbabilityPcts } from "@/types/buffer";
import { RiskBufferItemFields, type RiskFormValues } from "./risk-buffer-item-fields";

export type RiskBufferItemValues = z.output<typeof riskBufferItemSchema>;

type RiskBufferItemFormProps = {
  /** 編集する明細。新規登録では null */
  item: Extract<BufferItemDto, { type: "RISK" }> | null;
  probabilityPcts: BufferProbabilityPcts;
  onSubmit: (values: RiskBufferItemValues) => Promise<void>;
  onCancel: () => void;
};

/** リスクの明細の入力（確保量 = 発生確率 × 影響工数 は、登録時に計算する） */
export function RiskBufferItemForm({ item, probabilityPcts, onSubmit, onCancel }: RiskBufferItemFormProps) {
  const form = useForm<RiskFormValues, unknown, RiskBufferItemValues>({
    resolver: zodResolver(riskBufferItemSchema),
    defaultValues: {
      type: "RISK",
      title: item?.title ?? "",
      riskDescription: item?.riskDescription ?? "",
      impactHours: item?.impactHours ?? ("" as unknown as number),
      impactBreakdown: item?.impactBreakdown ?? "",
      probabilityLevel: item?.probabilityLevel,
      probabilityReason: item?.probabilityReason ?? "",
      releaseCondition: item?.releaseCondition ?? "",
    },
  });
  // 段階を変えない編集では登録時の確率を保つので、その段階だけは登録時の値を示す
  const pcts = item ? { ...probabilityPcts, [item.probabilityLevel]: item.probabilityPct } : probabilityPcts;

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <RiskBufferItemFields probabilityPcts={pcts} />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onCancel} submitLabel="保存" />
      </form>
    </Form>
  );
}
