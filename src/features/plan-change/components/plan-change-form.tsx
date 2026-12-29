"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { registerPlanChange } from "@/features/plan-change/actions/plan-change-actions";
import { planChangeFormSchema } from "@/features/plan-change/schemas";
import type { PlanChangeOverviewDto, PlanChangeTaskDto } from "@/applications/plan-change/plan-change-dto";
import { FormButtons } from "@/components/form/form-buttons";
import { runAction } from "@/components/form/run-action";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { formatBufferHours, formatSignedHours } from "@/utils/buffer-format";
import {
  calculateItemDelta,
  createItemFormValues,
  EMPTY_FORM_VALUES,
  toBaselineFormValues,
  type PlanChangeFormValues,
} from "../utils/plan-change-form-values";
import { PlanChangeItemFields } from "./plan-change-item-fields";
import { PlanChangeReasonFields } from "./plan-change-reason-fields";

type PlanChangeFormProps = Pick<PlanChangeOverviewDto, "tasks" | "phases" | "assignees"> & {
  wbsId: number;
  /** 画面を開いたときの計画の版。登録するまでに計画が変わっていれば、登録できない */
  planVersion: number;
};

/** 計画変更の登録（docs/specs/15-buffer.md 8章）。複数のタスクの変更を、1つの理由でまとめて登録する */
export function PlanChangeForm({ wbsId, planVersion, tasks, phases, assignees }: PlanChangeFormProps) {
  const router = useRouter();
  /** 登録した、工数の増えるスコープ変更。続けて、増えた範囲のバッファを追加するかを尋ねる */
  const [registeredScopeChangeId, setRegisteredScopeChangeId] = useState<number | null>(null);
  const listPath = `/wbs/${wbsId}/plan-changes`;
  const form = useForm<PlanChangeFormValues, unknown, z.output<typeof planChangeFormSchema>>({
    resolver: zodResolver(planChangeFormSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });
  const { control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const [category, items] = useWatch({ control, name: ["category", "items"] });

  const deltas = items.map((item) => calculateItemDelta(item, tasks));
  const totalHours = deltas.reduce((sum, delta) => sum + delta, 0);
  const totalDelta = formatSignedHours(totalHours);
  const itemsError = form.formState.errors.items?.root?.message ?? form.formState.errors.items?.message;

  const selectableTasks = (index: number) =>
    tasks.filter((task) => !items.some((item, other) => other !== index && item.taskId === task.taskId));
  const selectTask = (index: number, task: PlanChangeTaskDto) => {
    form.setValue(`items.${index}.taskId`, task.taskId, { shouldValidate: form.formState.isSubmitted });
    form.setValue(`items.${index}.baseline`, toBaselineFormValues(task.baseline));
  };

  const onSubmit = async (values: z.output<typeof planChangeFormSchema>) => {
    const registered = await runAction(
      () => registerPlanChange(wbsId, { planVersion, ...values }),
      "計画変更を登録しました"
    );
    if (!registered) return;
    if (values.category === "SCOPE_CHANGE" && totalHours > 0 && totalDelta !== "0h") {
      setRegisteredScopeChangeId(registered.data.id);
    } else {
      router.push(listPath);
    }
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
              <PlanChangeReasonFields />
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

      <AlertDialog open={registeredScopeChangeId !== null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>増えた範囲のバッファを追加しますか？</AlertDialogTitle>
            <AlertDialogDescription>
              {`スコープ変更で BAC が${formatBufferHours(totalHours)}増えました。増えた範囲のバッファを足していない間は、判定が厳しめに出ます。追加には決裁の変更が必要です。あとから、バッファ計画の画面でも追加できます。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => router.push(listPath)}>あとで</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => router.push(`/wbs/${wbsId}/buffer?scopeChangeId=${registeredScopeChangeId}`)}
            >
              バッファを追加する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
