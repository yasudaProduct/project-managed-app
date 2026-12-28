import type { ReactNode } from "react";
import { useFormContext } from "react-hook-form";
import type { z } from "zod";
import type { ratioBufferItemSchema } from "@/app/wbs/[id]/buffer/schemas";
import { IdSelectFormField } from "@/components/form/id-select-form-field";
import { TextFormField } from "@/components/form/text-form-field";

export type RatioFormValues = z.input<typeof ratioBufferItemSchema>;

type RatioBufferItemFieldsProps = {
  /** 比率の対象を選ぶ欄 */
  target: ReactNode;
  ratioDescription: string;
};

/** 比率の明細の入力欄。明細の項目を持つフォーム（Form）の中で使う */
export function RatioBufferItemFields({ target, ratioDescription }: RatioBufferItemFieldsProps) {
  const { control } = useFormContext<Omit<RatioFormValues, "type">>();
  return (
    <>
      <TextFormField control={control} name="title" label="内容" description="何に備えるか" />
      {target}
      <TextFormField control={control} name="ratioPct" label="比率（%）" kind="number" description={ratioDescription} />
      <TextFormField
        control={control}
        name="ratioReason"
        label="比率の理由"
        kind="textarea"
        description="例：類似案件の見積もり精度が±10%程度"
      />
      <TextFormField control={control} name="releaseCondition" label="不要になる条件（任意）" />
    </>
  );
}

/** WBS全体か工程を対象にした、比率の明細の入力欄 */
export function PhaseRatioBufferItemFields({ phases }: { phases: { id: number; name: string }[] }) {
  const { control } = useFormContext<RatioFormValues>();
  return (
    <RatioBufferItemFields
      target={
        <IdSelectFormField control={control} name="phaseId" label="対象" options={phases} emptyLabel="WBS全体" />
      }
      ratioDescription="対象のタスクの基準工数に掛けます。基準がないタスクは予定工数で計算します"
    />
  );
}
