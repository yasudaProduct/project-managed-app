import { useFormContext, useWatch } from "react-hook-form";
import { toRiskOptions } from "@/features/buffer/utils/to-risk-options";
import { IdSelectFormField } from "@/components/form/id-select-form-field";
import { RadioFormField } from "@/components/form/radio-form-field";
import { TextFormField } from "@/components/form/text-form-field";
import { formatBaseline } from "@/features/plan-change/utils/format-baseline";
import { Badge } from "@/components/ui/badge";
import { BUFFER_DRAWDOWN_CAUSES, BUFFER_DRAWDOWN_CAUSE_LABELS } from "@/types/buffer";
import type { ConfirmedImportAddedTaskDto, ConfirmedImportChangesDto } from "@/types/wbs-import";
import type { ConfirmedImportFormValues } from "../utils/confirmed-import-form-values";

type ConfirmedImportAdditionFieldsProps = {
  index: number;
  task: ConfirmedImportAddedTaskDto;
  risks: ConfirmedImportChangesDto["risks"];
};

/** 追加するタスク1件の扱い。計画変更・取り崩し・追加しない、から選ぶ */
export function ConfirmedImportAdditionFields({ index, task, risks }: ConfirmedImportAdditionFieldsProps) {
  const { control } = useFormContext<ConfirmedImportFormValues>();
  const [handling, causeType] = useWatch({
    control,
    name: [`additions.${index}.handling`, `additions.${index}.cause.type`],
  });
  return (
    <fieldset aria-label={`${task.taskNo} ${task.name}`} className="rounded-md border px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          {task.taskNo} {task.name}
        </span>
        <span className="text-muted-foreground">
          {task.phaseName ?? "—"}・基準 {formatBaseline(task.baseline)}
        </span>
        {task.isRevived && <Badge variant="outline">削除済みから復活</Badge>}
      </div>
      <RadioFormField
        control={control}
        name={`additions.${index}.handling`}
        label="追加するタスクの扱い"
        isInline
        isLabelHidden
        options={[
          { value: "PLAN_CHANGE", label: "計画変更として追加" },
          // 移す工数がないので、取り崩しにはならない
          { value: "DRAWDOWN", label: "バッファの取り崩しとして追加", disabled: task.baseline.manHours === 0 },
          { value: "SKIP", label: "追加しない" },
        ]}
      />
      {handling === "DRAWDOWN" && (
        <div className="mb-1 mt-2 space-y-3 border-l-2 pl-3">
          <RadioFormField
            control={control}
            name={`additions.${index}.cause.type`}
            label="理由の区分"
            isInline
            options={BUFFER_DRAWDOWN_CAUSES.map((cause) => ({
              value: cause,
              label: BUFFER_DRAWDOWN_CAUSE_LABELS[cause],
            }))}
          />
          {causeType === "RISK_OCCURRENCE" && (
            <IdSelectFormField
              control={control}
              name={`additions.${index}.cause.itemId`}
              label="発生したリスク"
              options={toRiskOptions(risks)}
            />
          )}
          <TextFormField
            control={control}
            name={`additions.${index}.reason`}
            label="理由"
            kind="textarea"
            description="何が起きて、この作業が必要になったか"
          />
        </div>
      )}
    </fieldset>
  );
}
