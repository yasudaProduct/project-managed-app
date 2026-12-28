"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { addBuffer } from "@/app/wbs/[id]/actions/buffer-operation-actions";
import { bufferAdditionFormSchema } from "@/app/wbs/[id]/buffer/schemas";
import type { BufferAdditionItemInput, BufferOperationsDto } from "@/applications/buffer/buffer-operation-dto";
import { DateFormField } from "@/components/form/date-form-field";
import { FormButtons } from "@/components/form/form-buttons";
import { IdSelectFormField } from "@/components/form/id-select-form-field";
import { RadioFormField } from "@/components/form/radio-form-field";
import { runAction } from "@/components/form/run-action";
import { TextFormField } from "@/components/form/text-form-field";
import { Form } from "@/components/ui/form";
import type { BufferProbabilityLevel, BufferProbabilityPcts } from "@/types/buffer";
import { formatSignedHours } from "@/utils/buffer-format";
import { formatDate } from "@/utils/date-util";
import { PhaseRatioBufferItemFields, RatioBufferItemFields } from "./ratio-buffer-item-fields";
import { RiskBufferItemFields } from "./risk-buffer-item-fields";

/** すべての種別の項目を持つ。選んだ種別で使わない項目は、送信するときに取り除く */
type BufferAdditionFormValues = {
  type: BufferAdditionItemInput["type"];
  title: string;
  releaseCondition: string;
  riskDescription: string;
  impactHours: string;
  impactBreakdown: string;
  probabilityLevel: BufferProbabilityLevel | "";
  probabilityReason: string;
  phaseId: number | null;
  scopeChangeId: number | null;
  ratioPct: string;
  ratioReason: string;
  reason: string;
  approver: string;
  approvedOn: string;
};

type BufferAdditionFormProps = {
  wbsId: number;
  operations: BufferOperationsDto;
  /** 初めから選んでおくスコープ変更。なければ null */
  initialScopeChangeId: number | null;
  phases: { id: number; name: string }[];
  probabilityPcts: BufferProbabilityPcts;
  onClose: () => void;
};

/** 追加：決裁の変更を経て、根拠つきの新しい明細として確保量を増やす */
export function BufferAdditionForm({
  wbsId,
  operations: { planVersion, scopeChanges },
  initialScopeChangeId,
  phases,
  probabilityPcts,
  onClose,
}: BufferAdditionFormProps) {
  const form = useForm<BufferAdditionFormValues, unknown, z.output<typeof bufferAdditionFormSchema>>({
    resolver: zodResolver(bufferAdditionFormSchema),
    defaultValues: {
      type: initialScopeChangeId === null ? "RISK" : "SCOPE_CHANGE_RATIO",
      title: "",
      releaseCondition: "",
      riskDescription: "",
      impactHours: "",
      impactBreakdown: "",
      probabilityLevel: "",
      probabilityReason: "",
      phaseId: null,
      scopeChangeId: initialScopeChangeId,
      ratioPct: "",
      ratioReason: "",
      reason: "",
      approver: "",
      approvedOn: "",
    },
  });
  const { control } = form;
  const type = useWatch({ control, name: "type" });

  const onSubmit = async ({ reason, approver, approvedOn, ...item }: z.output<typeof bufferAdditionFormSchema>) => {
    const input = { planVersion, item, reason, approver, approvedOn };
    if (await runAction(() => addBuffer(wbsId, input), "バッファを追加しました")) onClose();
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
        <RadioFormField
          control={control}
          name="type"
          label="種別"
          options={[
            { value: "RISK", label: "リスク" },
            { value: "RATIO", label: "比率（WBS全体・工程）" },
            {
              value: "SCOPE_CHANGE_RATIO",
              label: "比率（スコープ変更で増えた範囲）",
              disabled: scopeChanges.length === 0,
            },
          ]}
        />
        {type === "RISK" && <RiskBufferItemFields probabilityPcts={probabilityPcts} />}
        {type === "RATIO" && <PhaseRatioBufferItemFields phases={phases} />}
        {type === "SCOPE_CHANGE_RATIO" && (
          <RatioBufferItemFields
            target={
              <IdSelectFormField
                control={control}
                name="scopeChangeId"
                label="対象のスコープ変更"
                options={scopeChanges.map((change) => ({ id: change.id, name: describeScopeChange(change) }))}
              />
            }
            ratioDescription="スコープ変更で増えた工数に掛けます"
          />
        )}
        <div className="space-y-4 border-t pt-4">
          <TextFormField control={control} name="reason" label="追加の理由" kind="textarea" />
          <div className="grid items-start gap-4 md:grid-cols-2">
            <TextFormField control={control} name="approver" label="承認者" />
            <DateFormField control={control} name="approvedOn" label="承認日" />
          </div>
        </div>
        <FormButtons isSubmitting={form.formState.isSubmitting} onCancel={onClose} submitLabel="追加する" />
      </form>
    </Form>
  );
}

function describeScopeChange(change: BufferOperationsDto["scopeChanges"][number]): string {
  const date = formatDate(new Date(change.changedOn), "YYYY/MM/DD");
  return `${date} ${change.description}（${formatSignedHours(change.deltaHours)}）${change.hasBuffer ? "・追加済み" : ""}`;
}
