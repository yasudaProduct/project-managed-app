"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { ratioBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { Form } from "@/components/ui/form";
import { PhaseRatioBufferItemFields, type RatioFormValues } from "./ratio-buffer-item-fields";

export type RatioBufferItemValues = z.output<typeof ratioBufferItemSchema>;

type RatioBufferItemFormProps = {
  /** 編集する明細。新規登録では null */
  item: Extract<BufferItemDto, { type: "RATIO" }> | null;
  phases: { id: number; name: string }[];
  onSubmit: (values: RatioBufferItemValues) => Promise<void>;
  onCancel: () => void;
};

/** 比率の明細の入力（確保量 = 対象の基準工数 × 比率 は、登録時に計算する） */
export function RatioBufferItemForm({ item, phases, onSubmit, onCancel }: RatioBufferItemFormProps) {
  const form = useForm<RatioFormValues, unknown, RatioBufferItemValues>({
    resolver: zodResolver(ratioBufferItemSchema),
    defaultValues: {
      type: "RATIO",
      title: item?.title ?? "",
      phaseId: item?.phaseId ?? null,
      ratioPct: item?.ratioPct ?? ("" as unknown as number),
      ratioReason: item?.ratioReason ?? "",
      releaseCondition: item?.releaseCondition ?? "",
    },
  });

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <PhaseRatioBufferItemFields phases={phases} />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onCancel} submitLabel="保存" />
      </form>
    </Form>
  );
}
