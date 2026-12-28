"use client";

import { X } from "lucide-react";
import type { Control } from "react-hook-form";
import type { PlanChangeTaskDto } from "@/applications/plan-change/plan-change-dto";
import { DatePicker } from "@/components/date-picker";
import { TextFormField } from "@/components/form/text-form-field";
import { Button } from "@/components/ui/button";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PLAN_CHANGE_ITEM_TYPE_LABELS } from "@/types/plan-change";
import { formatSignedHours } from "@/utils/buffer-format";
import { formatBaseline } from "./format-baseline";
import type { PlanChangeFormValues, PlanChangeItemFormValues } from "./plan-change-form-values";
import { PlanChangeTaskPicker } from "./plan-change-task-picker";

type Option = { id: number; name: string };

type PlanChangeItemFieldsProps = {
  control: Control<PlanChangeFormValues>;
  index: number;
  item: PlanChangeItemFormValues;
  deltaHours: number;
  /** 選べるタスク（ほかの変更で選んだタスクを除く） */
  tasks: PlanChangeTaskDto[];
  phases: Option[];
  assignees: Option[];
  onSelectTask: (task: PlanChangeTaskDto) => void;
  onRemove: () => void;
};

/** タスク1件分の変更の入力欄。種類（追加・削除・基準の変更）によって項目が変わる */
export function PlanChangeItemFields({
  control,
  index,
  item,
  deltaHours,
  tasks,
  phases,
  assignees,
  onSelectTask,
  onRemove,
}: PlanChangeItemFieldsProps) {
  const title = `変更${index + 1}`;
  const selectedTask = tasks.find((task) => task.taskId === item.taskId);

  return (
    <div role="group" aria-label={`${title}：${PLAN_CHANGE_ITEM_TYPE_LABELS[item.type]}`} className="space-y-3 rounded-md border p-4">
      <div className="flex items-center justify-between">
        <span className="font-medium">{PLAN_CHANGE_ITEM_TYPE_LABELS[item.type]}</span>
        <div className="flex items-center gap-2">
          <span className="text-sm">{formatSignedHours(deltaHours)}</span>
          <Button type="button" variant="ghost" size="icon" aria-label={`${title}を取り除く`} onClick={onRemove}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {item.type === "ADD" ? (
        <div className="grid items-start gap-4 md:grid-cols-3">
          <TextFormField control={control} name={`items.${index}.name`} label="タスク名" />
          <IdSelectField control={control} name={`items.${index}.phaseId`} label="工程" options={phases} />
          <IdSelectField
            control={control}
            name={`items.${index}.assigneeId`}
            label="担当者"
            options={assignees}
            emptyLabel="未割当"
          />
        </div>
      ) : (
        <FormField
          control={control}
          name={`items.${index}.taskId`}
          render={() => (
            <FormItem>
              <FormLabel>タスク</FormLabel>
              <PlanChangeTaskPicker
                tasks={tasks}
                selectedTask={selectedTask}
                disablesStarted={item.type === "BASELINE_CHANGE"}
                onSelect={onSelectTask}
              />
              <FormMessage />
              {selectedTask && (
                <p className="text-sm text-muted-foreground">
                  {`今の基準：${formatBaseline(selectedTask.baseline)}`}
                  {item.type === "BASELINE_CHANGE" && "（予定は変わりません。必要なら、タスクの編集画面で変えてください）"}
                </p>
              )}
            </FormItem>
          )}
        />
      )}

      {item.type === "REMOVE" && selectedTask?.isStarted && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          着手済みのタスクです。削除しても実績は残り、超過として計上されます。
        </p>
      )}

      {(item.type === "ADD" || selectedTask) && item.type !== "REMOVE" && (
        <div className="grid items-start gap-4 md:grid-cols-3">
          <DateField control={control} name={`items.${index}.baseline.startDate`} label="基準開始日" />
          <DateField control={control} name={`items.${index}.baseline.endDate`} label="基準終了日" />
          <TextFormField
            control={control}
            name={`items.${index}.baseline.manHours`}
            label="基準工数（h）"
            kind="number"
          />
        </div>
      )}
    </div>
  );
}

/** 日付（YYYY/MM/DD）の入力欄 */
export function DateField({
  control,
  name,
  label,
}: {
  control: Control<PlanChangeFormValues>;
  name: "approval.approvedOn" | `items.${number}.baseline.${"startDate" | "endDate"}`;
  label: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <DatePicker field={field} />
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** 未選択（null）を表す選択値 */
const NONE = "none";

function IdSelectField({
  control,
  name,
  label,
  options,
  emptyLabel,
}: {
  control: Control<PlanChangeFormValues>;
  name: `items.${number}.${"phaseId" | "assigneeId"}`;
  label: string;
  options: Option[];
  /** 選ばないことを表す選択肢。なければ、必ず選ぶ項目とする */
  emptyLabel?: string;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            value={field.value === null ? (emptyLabel ? NONE : "") : String(field.value)}
            onValueChange={(value) => field.onChange(value === NONE ? null : Number(value))}
          >
            <FormControl>
              <SelectTrigger>
                <SelectValue placeholder="選択してください" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {emptyLabel && <SelectItem value={NONE}>{emptyLabel}</SelectItem>}
              {options.map((option) => (
                <SelectItem key={option.id} value={String(option.id)}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
