import { useFormContext } from "react-hook-form";
import type { z } from "zod";
import type { riskBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import { RadioFormField } from "@/components/form/radio-form-field";
import { TextFormField } from "@/components/form/text-form-field";
import {
  BUFFER_PROBABILITY_LEVELS,
  BUFFER_PROBABILITY_LEVEL_LABELS,
  type BufferProbabilityPcts,
} from "@/types/buffer";

export type RiskFormValues = z.input<typeof riskBufferItemSchema>;

/** 発生確率の段階の選択肢（例：高（70%）） */
export function toProbabilityOptions(pcts: BufferProbabilityPcts): { value: string; label: string }[] {
  return BUFFER_PROBABILITY_LEVELS.map((level) => ({
    value: level,
    label: `${BUFFER_PROBABILITY_LEVEL_LABELS[level]}（${pcts[level]}%）`,
  }));
}

/** リスクの明細の入力欄。明細の項目を持つフォーム（Form）の中で使う */
export function RiskBufferItemFields({ probabilityPcts }: { probabilityPcts: BufferProbabilityPcts }) {
  const { control } = useFormContext<RiskFormValues>();
  return (
    <>
      <TextFormField control={control} name="title" label="内容" description="何に備えるか" />
      <TextFormField
        control={control}
        name="riskDescription"
        label="リスクの記述"
        kind="textarea"
        description="原因 → 何が起きるか → どう影響するか"
      />
      <TextFormField
        control={control}
        name="impactHours"
        label="影響工数（h）"
        kind="number"
        description="リスクが起きたときの対応の工数。事前に打つ手の工数は含めず、WBS のタスクにします"
      />
      <TextFormField
        control={control}
        name="impactBreakdown"
        label="影響工数の内訳"
        kind="textarea"
        description="起きたときに何をするか、その工数"
      />
      <RadioFormField
        control={control}
        name="probabilityLevel"
        label="発生確率"
        isInline
        options={toProbabilityOptions(probabilityPcts)}
      />
      <TextFormField control={control} name="probabilityReason" label="発生確率の根拠" />
      <TextFormField
        control={control}
        name="releaseCondition"
        label="不要になる条件"
        description="いつ解放を検討するか（例：外部API仕様の確定）"
      />
    </>
  );
}
