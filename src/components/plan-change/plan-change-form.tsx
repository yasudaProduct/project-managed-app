"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { registerPlanChange } from "@/app/wbs/[id]/actions/plan-change-actions";
import { planChangeFormSchema } from "@/app/wbs/[id]/plan-changes/schemas";
import type { PlanChangeOverviewDto, PlanChangeTaskDto } from "@/applications/plan-change/plan-change-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { runAction } from "@/components/form/run-action";
import { TextFormField } from "@/components/form/text-form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { PLAN_CHANGE_CATEGORIES, PLAN_CHANGE_CATEGORY_LABELS, type PlanChangeCategory } from "@/types/plan-change";
import { formatSignedHours } from "@/utils/buffer-format";
import {
  calculateItemDelta,
  createItemFormValues,
  EMPTY_FORM_VALUES,
  toBaselineFormValues,
  type PlanChangeFormValues,
} from "./plan-change-form-values";
import { DateField, PlanChangeItemFields } from "./plan-change-item-fields";

type PlanChangeFormProps = Pick<PlanChangeOverviewDto, "tasks" | "phases" | "assignees"> & {
  wbsId: number;
  /** 画面を開いたときの計画の版。登録するまでに計画が変わっていれば、登録できない */
  planVersion: number;
};

const CATEGORY_DESCRIPTIONS: Record<PlanChangeCategory, string> = {
  SCOPE_CHANGE: "作る範囲が増えた、または減った。有償・無償と承認者を記録します",
  REPLAN: "範囲は変えずに、タスクを分ける・まとめる。増減の合計が0hのときだけ登録できます",
  CORRECTION: "重複したタスクや、間違えて入力した基準を直す。タスクの追加はできません",
};

/** 計画変更の登録（docs/specs/15-buffer.md 8章）。複数のタスクの変更を、1つの理由でまとめて登録する */
export function PlanChangeForm({ wbsId, planVersion, tasks, phases, assignees }: PlanChangeFormProps) {
  const router = useRouter();
  const listPath = `/wbs/${wbsId}/plan-changes`;
  const form = useForm<PlanChangeFormValues, unknown, z.output<typeof planChangeFormSchema>>({
    resolver: zodResolver(planChangeFormSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });
  const { control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const [category, items] = useWatch({ control, name: ["category", "items"] });

  const deltas = items.map((item) => calculateItemDelta(item, tasks));
  const totalDelta = formatSignedHours(deltas.reduce((sum, delta) => sum + delta, 0));
  const itemsError = form.formState.errors.items?.root?.message ?? form.formState.errors.items?.message;

  const selectableTasks = (index: number) =>
    tasks.filter((task) => !items.some((item, other) => other !== index && item.taskId === task.taskId));
  const selectTask = (index: number, task: PlanChangeTaskDto) => {
    form.setValue(`items.${index}.taskId`, task.taskId, { shouldValidate: form.formState.isSubmitted });
    form.setValue(`items.${index}.baseline`, toBaselineFormValues(task.baseline));
  };

  const onSubmit = async (values: z.output<typeof planChangeFormSchema>) => {
    const isRegistered = await runAction(
      () => registerPlanChange(wbsId, { planVersion, ...values }),
      "計画変更を登録しました"
    );
    if (isRegistered) router.push(listPath);
  };

  return (
    <div className="container mx-auto mt-4 space-y-4">
      <Link href={listPath} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" />
        計画変更の一覧
      </Link>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>計画変更の登録</CardTitle>
              <CardDescription>
                登録すると、タスクの追加・削除と基準の変更がすぐに反映されます。登録した記録は、後から変更・削除できません。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <CategoryField control={control} />
              {category === "SCOPE_CHANGE" && (
                <div className="grid items-start gap-4 md:grid-cols-3">
                  <PaidField control={control} />
                  <TextFormField control={control} name="approval.approver" label="承認者" />
                  <DateField control={control} name="approval.approvedOn" label="承認日" />
                </div>
              )}
              <TextFormField
                control={control}
                name="description"
                label="説明"
                kind="textarea"
                description="何を、なぜ変えるか。BAC の内訳にも表示します"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-lg">変更するタスク</CardTitle>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={category === "CORRECTION"}
                  onClick={() => append(createItemFormValues("ADD"))}
                >
                  <Plus className="h-4 w-4" />
                  タスクを追加
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append(createItemFormValues("REMOVE"))}
                >
                  タスクを削除
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append(createItemFormValues("BASELINE_CHANGE"))}
                >
                  基準を変更
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {fields.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  右上のボタンから、変更を追加してください。複数のタスクの変更を、1件の記録にまとめられます。
                </p>
              )}
              {fields.map((field, index) =>
                items[index] ? (
                  <PlanChangeItemFields
                    key={field.id}
                    control={control}
                    index={index}
                    item={items[index]}
                    deltaHours={deltas[index]}
                    tasks={selectableTasks(index)}
                    phases={phases}
                    assignees={assignees}
                    onSelectTask={(task) => selectTask(index, task)}
                    onRemove={() => remove(index)}
                  />
                ) : null
              )}
              {itemsError && <p className="text-sm font-medium text-destructive">{itemsError}</p>}

              <div className="flex items-center justify-end gap-3 border-t pt-4">
                {category === "REPLAN" && totalDelta !== "0h" && (
                  <p className="text-sm text-destructive">組み替えは、合計が0hのときだけ登録できます。</p>
                )}
                <p>
                  <span className="mr-2 text-sm text-muted-foreground">増減の合計</span>
                  <span className="text-lg font-semibold">{totalDelta}</span>
                </p>
              </div>
            </CardContent>
          </Card>

          <FormButtons
            isSubmitting={form.formState.isSubmitting}
            submitLabel="登録する"
            onCancel={() => router.push(listPath)}
          />
        </form>
      </Form>
    </div>
  );
}

type FieldProps = { control: ReturnType<typeof useForm<PlanChangeFormValues>>["control"] };

function CategoryField({ control }: FieldProps) {
  return (
    <FormField
      control={control}
      name="category"
      render={({ field }) => (
        <FormItem>
          <FormLabel>区分</FormLabel>
          <RadioGroup value={field.value} onValueChange={field.onChange} name={field.name}>
            {PLAN_CHANGE_CATEGORIES.map((category) => (
              <label key={category} className="flex cursor-pointer items-start gap-2 text-sm">
                <RadioGroupItem value={category} className="mt-0.5" />
                <span>
                  {PLAN_CHANGE_CATEGORY_LABELS[category]}
                  <span className="ml-2 text-muted-foreground">{CATEGORY_DESCRIPTIONS[category]}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function PaidField({ control }: FieldProps) {
  return (
    <FormField
      control={control}
      name="approval.isPaid"
      render={({ field }) => (
        <FormItem>
          <FormLabel>有償・無償</FormLabel>
          <RadioGroup
            value={field.value}
            onValueChange={field.onChange}
            name={field.name}
            className="flex h-10 items-center gap-4"
          >
            {[
              { value: "PAID", label: "有償" },
              { value: "FREE", label: "無償" },
            ].map(({ value, label }) => (
              <label key={value} className="flex cursor-pointer items-center gap-2 text-sm">
                <RadioGroupItem value={value} />
                {label}
              </label>
            ))}
          </RadioGroup>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
