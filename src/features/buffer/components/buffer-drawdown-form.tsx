"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { drawDownBuffer } from "@/features/buffer/actions/buffer-operation-actions";
import { createBufferDrawdownFormSchema } from "@/features/buffer/schemas";
import type { BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import type { BufferItemDto } from "@/applications/buffer/buffer-plan-dto";
import { DateFormField } from "@/components/form/date-form-field";
import { FormButtons } from "@/components/form/form-buttons";
import { IdSelectFormField } from "@/components/form/id-select-form-field";
import { RadioFormField } from "@/components/form/radio-form-field";
import { runAction } from "@/components/form/run-action";
import { TextFormField } from "@/components/form/text-form-field";
import { Form } from "@/components/ui/form";
import {
  BUFFER_DRAWDOWN_CAUSES,
  BUFFER_DRAWDOWN_CAUSE_LABELS,
  type BufferDrawdownCause,
} from "@/types/buffer";
import { formatBufferHours } from "@/utils/buffer-format";
import { BufferShortageConfirmation } from "./buffer-shortage-confirmation";
import { toRiskOptions } from "../utils/to-risk-options";

type BufferDrawdownFormValues = {
  cause: { type: BufferDrawdownCause | ""; itemId: number | null };
  reason: string;
  task: { name: string; phaseId: number | null; assigneeId: number | null; startDate: string; endDate: string };
  hours: string;
  acceptsShortage: boolean;
};
type BufferDrawdownValues = z.output<ReturnType<typeof createBufferDrawdownFormSchema>>;

type BufferDrawdownFormProps = {
  wbsId: number;
  operations: BufferOperationsDto;
  items: BufferItemDto[];
  onClose: () => void;
};

/** 取り崩し：バッファから工数を移して、これから行う作業のタスクを作る */
export function BufferDrawdownForm({ wbsId, operations, items, onClose }: BufferDrawdownFormProps) {
  const router = useRouter();
  const { planVersion, balance, phases, assignees } = operations;
  const form = useForm<BufferDrawdownFormValues, unknown, BufferDrawdownValues>({
    resolver: zodResolver(createBufferDrawdownFormSchema(balance)),
    defaultValues: {
      cause: { type: "", itemId: null },
      reason: "",
      task: { name: "", phaseId: null, assigneeId: null, startDate: "", endDate: "" },
      hours: "",
      acceptsShortage: false,
    },
  });
  const { control } = form;
  const [causeType, enteredHours] = useWatch({ control, name: ["cause.type", "hours"] });
  const hours = Number(enteredHours);
  const isOverRemaining = hours > balance.remainingHours && hours <= balance.unusedHours && hours > 0;

  const onSubmit = async (values: BufferDrawdownValues) => {
    // 確認が要るのはバッファ残を超えるときだけ。確認した後に工数を減らしたら、確認していないものとして送る
    const input = { planVersion, ...values, acceptsShortage: isOverRemaining && values.acceptsShortage };
    if (await runAction(() => drawDownBuffer(wbsId, input), "バッファを取り崩し、タスクを作りました")) {
      onClose();
    } else {
      // 実績の取り込みなどで超過が変わると、上限も変わる。入力を残したまま、最新の量を読み直す
      router.refresh();
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <RadioFormField
          control={control}
          name="cause.type"
          label="理由の区分"
          isInline
          options={BUFFER_DRAWDOWN_CAUSES.map((cause) => ({
            value: cause,
            label: BUFFER_DRAWDOWN_CAUSE_LABELS[cause],
          }))}
        />
        <p className="text-sm text-muted-foreground">
          {"計画漏れは、合意した範囲の中で漏れていた作業です。作る範囲が増えたときは、"}
          <Link href={`/wbs/${wbsId}/plan-changes/new`} className="underline">
            計画変更
          </Link>
          {"として登録してください。"}
        </p>
        {causeType === "RISK_OCCURRENCE" && (
          <IdSelectFormField
            control={control}
            name="cause.itemId"
            label="発生したリスク"
            options={toRiskOptions(items.filter((item) => item.type === "RISK"))}
          />
        )}
        <TextFormField
          control={control}
          name="reason"
          label="理由"
          kind="textarea"
          description="何が起きて、どの作業が必要になったか"
        />

        <div className="space-y-4 border-t pt-4">
          <TextFormField
            control={control}
            name="task.name"
            label="タスク名"
            description="タスクNoは、工程の続きの番号で自動で付けます"
          />
          <div className="grid items-start gap-4 md:grid-cols-2">
            <IdSelectFormField control={control} name="task.phaseId" label="工程" options={phases} />
            <IdSelectFormField
              control={control}
              name="task.assigneeId"
              label="担当者"
              options={assignees}
              emptyLabel="未割当"
            />
            <DateFormField control={control} name="task.startDate" label="予定開始日" />
            <DateFormField control={control} name="task.endDate" label="予定終了日" />
          </div>
          <TextFormField
            control={control}
            name="hours"
            label="工数（h）"
            kind="number"
            description={`バッファ残は ${formatBufferHours(balance.remainingHours)}、取り崩せる上限（未使用の枠）は ${formatBufferHours(balance.unusedHours)} です。タスクの基準と予定の工数になります`}
          />
        </div>

        {isOverRemaining && <BufferShortageConfirmation />}
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="取り崩しを登録" />
      </form>
    </Form>
  );
}
