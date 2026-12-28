"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { ratioBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { TextFormField } from "@/components/form/text-form-field";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type RatioFormValues = z.input<typeof ratioBufferItemSchema>;
export type RatioBufferItemValues = z.output<typeof ratioBufferItemSchema>;

type RatioBufferItemFormProps = {
  /** 編集する明細。新規登録では null */
  item: Extract<BufferItemDto, { type: "RATIO" }> | null;
  phases: { id: number; name: string }[];
  onSubmit: (values: RatioBufferItemValues) => Promise<void>;
  onCancel: () => void;
};

/** 対象の選択値（WBS全体） */
const WHOLE_WBS = "all";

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
        <TextFormField control={form.control} name="title" label="内容" description="何に備えるか" />
        <FormField
          control={form.control}
          name="phaseId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>対象</FormLabel>
              <Select
                value={field.value === null ? WHOLE_WBS : String(field.value)}
                onValueChange={(value) => field.onChange(value === WHOLE_WBS ? null : Number(value))}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectItem value={WHOLE_WBS}>WBS全体</SelectItem>
                  {phases.map((phase) => (
                    <SelectItem key={phase.id} value={String(phase.id)}>
                      {phase.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <TextFormField
          control={form.control}
          name="ratioPct"
          label="比率（%）"
          kind="number"
          description="対象のタスクの基準工数に掛けます。基準がないタスクは予定工数で計算します"
        />
        <TextFormField
          control={form.control}
          name="ratioReason"
          label="比率の理由"
          kind="textarea"
          description="例：類似案件の見積もり精度が±10%程度"
        />
        <TextFormField control={form.control} name="releaseCondition" label="不要になる条件（任意）" />
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onCancel} submitLabel="保存" />
      </form>
    </Form>
  );
}
