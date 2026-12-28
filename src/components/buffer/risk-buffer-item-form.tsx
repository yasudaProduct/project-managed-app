"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { riskBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { Form, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  BUFFER_PROBABILITY_LEVELS,
  BUFFER_PROBABILITY_LEVEL_LABELS,
  type BufferProbabilityPcts,
} from "@/types/buffer";
import { BufferFormButtons } from "./buffer-form-buttons";
import { BufferTextField } from "./buffer-text-field";

type RiskFormValues = z.input<typeof riskBufferItemSchema>;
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
        <BufferTextField control={form.control} name="title" label="内容" description="何に備えるか" />
        <BufferTextField
          control={form.control}
          name="riskDescription"
          label="リスクの記述"
          kind="textarea"
          description="原因 → 何が起きるか → どう影響するか"
        />
        <BufferTextField
          control={form.control}
          name="impactHours"
          label="影響工数（h）"
          kind="number"
          description="リスクが起きたときの対応の工数。事前に打つ手の工数は含めず、WBS のタスクにします"
        />
        <BufferTextField
          control={form.control}
          name="impactBreakdown"
          label="影響工数の内訳"
          kind="textarea"
          description="起きたときに何をするか、その工数"
        />
        <FormField
          control={form.control}
          name="probabilityLevel"
          render={({ field }) => (
            <FormItem>
              <Label>発生確率</Label>
              <RadioGroup
                value={field.value ?? ""}
                onValueChange={field.onChange}
                aria-label="発生確率"
                className="flex gap-6"
              >
                {BUFFER_PROBABILITY_LEVELS.map((level) => (
                  <div key={level} className="flex items-center space-x-2">
                    <RadioGroupItem value={level} id={`buffer-probability-${level}`} />
                    <Label htmlFor={`buffer-probability-${level}`} className="cursor-pointer font-normal">
                      {`${BUFFER_PROBABILITY_LEVEL_LABELS[level]}（${pcts[level]}%）`}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              <FormMessage />
            </FormItem>
          )}
        />
        <BufferTextField control={form.control} name="probabilityReason" label="発生確率の根拠" />
        <BufferTextField
          control={form.control}
          name="releaseCondition"
          label="不要になる条件"
          description="いつ解放を検討するか（例：外部API仕様の確定）"
        />
        <BufferFormButtons isSubmitting={form.formState.isSubmitting} onCancel={onCancel} submitLabel="保存" />
      </form>
    </Form>
  );
}
