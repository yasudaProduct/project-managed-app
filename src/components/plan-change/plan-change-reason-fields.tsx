import { useFormContext, useWatch } from "react-hook-form";
import { RadioFormField } from "@/components/form/radio-form-field";
import { TextFormField } from "@/components/form/text-form-field";
import { PLAN_CHANGE_CATEGORIES, PLAN_CHANGE_CATEGORY_LABELS, type PlanChangeCategory } from "@/types/plan-change";
import {
  EMPTY_APPROVAL,
  ScopeChangeApprovalFields,
  type ScopeChangeApprovalFormValues,
} from "./scope-change-approval-fields";

const CATEGORY_DESCRIPTIONS: Record<PlanChangeCategory, string> = {
  SCOPE_CHANGE: "作る範囲が増えた、または減った。有償・無償と承認者を記録します",
  REPLAN: "範囲は変えずに、タスクを分ける・まとめる。増減の合計が0hのときだけ登録できます",
  CORRECTION: "重複したタスクや、間違えて入力した基準を直す。タスクの追加はできません",
};

/** 計画変更の理由の入力値 */
export type PlanChangeReasonFormValues = {
  category: PlanChangeCategory | "";
  /** スコープ変更のときだけ入力する */
  approval: ScopeChangeApprovalFormValues;
  description: string;
};

export const EMPTY_REASON: PlanChangeReasonFormValues = { category: "", approval: EMPTY_APPROVAL, description: "" };

/** 計画変更の理由の入力欄（区分・承認・説明）。値を最上位に持つフォーム（Form）の中で使う */
export function PlanChangeReasonFields() {
  const { control } = useFormContext<PlanChangeReasonFormValues>();
  const category = useWatch({ control, name: "category" });
  return (
    <>
      <RadioFormField
        control={control}
        name="category"
        label="区分"
        options={PLAN_CHANGE_CATEGORIES.map((value) => ({
          value,
          label: PLAN_CHANGE_CATEGORY_LABELS[value],
          description: CATEGORY_DESCRIPTIONS[value],
        }))}
      />
      {category === "SCOPE_CHANGE" && <ScopeChangeApprovalFields />}
      <TextFormField
        control={control}
        name="description"
        label="説明"
        kind="textarea"
        description="何を、なぜ変えるか。BAC の内訳にも表示します"
      />
    </>
  );
}
