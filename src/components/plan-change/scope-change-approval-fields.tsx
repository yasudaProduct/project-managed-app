import { useFormContext } from "react-hook-form";
import { DateFormField } from "@/components/form/date-form-field";
import { RadioFormField } from "@/components/form/radio-form-field";
import { TextFormField } from "@/components/form/text-form-field";

/** スコープ変更の承認の入力値。日付は入力欄の文字列（YYYY/MM/DD）のまま持つ */
export type ScopeChangeApprovalFormValues = { isPaid: "PAID" | "FREE" | ""; approver: string; approvedOn: string };

export const EMPTY_APPROVAL: ScopeChangeApprovalFormValues = { isPaid: "", approver: "", approvedOn: "" };

/** スコープ変更の承認の入力欄。値を approval に持つフォーム（Form）の中で使う */
export function ScopeChangeApprovalFields() {
  const { control } = useFormContext<{ approval: ScopeChangeApprovalFormValues }>();
  return (
    <div className="grid items-start gap-4 md:grid-cols-3">
      <RadioFormField
        control={control}
        name="approval.isPaid"
        label="有償・無償"
        isInline
        options={[
          { value: "PAID", label: "有償" },
          { value: "FREE", label: "無償" },
        ]}
      />
      <TextFormField control={control} name="approval.approver" label="承認者" />
      <DateFormField control={control} name="approval.approvedOn" label="承認日" />
    </div>
  );
}
