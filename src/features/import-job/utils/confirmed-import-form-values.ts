import type { z } from "zod";
import type { createConfirmedImportFormSchema } from "@/features/import-job/schemas";
import { EMPTY_REASON, type PlanChangeReasonFormValues } from "@/features/plan-change/components/plan-change-reason-fields";
import type { BufferDrawdownCause } from "@/types/buffer";
import type { ConfirmedImportChangesDto } from "@/types/wbs-import";
import type { ImportAdditionHandling } from "@/utils/confirmed-import-totals";
import type { ConfirmedWbsImport } from "../components/wbs-import-preview-parts";

/** 確定後のインポートのプレビューの入力値。使わない項目は、送信するときに取り除く */
export type ConfirmedImportFormValues = PlanChangeReasonFormValues & {
  /** changes.added と同じ並び */
  additions: {
    handling: ImportAdditionHandling;
    /** 以下の2つは、取り崩しとして追加するときの項目 */
    cause: { type: BufferDrawdownCause | ""; itemId: number | null };
    reason: string;
  }[];
  deletedTaskNos: string[];
  acceptsShortage: boolean;
};

/** 追加は計画変更として行い、削除はしない状態から始める */
export function createConfirmedImportFormValues({ added }: ConfirmedImportChangesDto): ConfirmedImportFormValues {
  return {
    ...EMPTY_REASON,
    additions: added.map(() => ({ handling: "PLAN_CHANGE", cause: { type: "", itemId: null }, reason: "" })),
    deletedTaskNos: [],
    acceptsShortage: false,
  };
}

/** 検証済みの入力値を、実行側へ渡す内容にする。needsShortageConfirmation は、バッファ残を超えているか */
export function toConfirmedWbsImport(
  { planVersion, added }: ConfirmedImportChangesDto,
  values: z.output<ReturnType<typeof createConfirmedImportFormSchema>>,
  needsShortageConfirmation: boolean
): ConfirmedWbsImport {
  return {
    confirmedDeletedTaskNos: values.deletedTaskNos,
    decision: {
      planVersion,
      additions: values.additions.map((addition, index) => ({
        taskNo: added[index].taskNo,
        manHours: added[index].baseline.manHours,
        ...addition,
      })),
      planChange:
        values.category === "NONE"
          ? null
          : { category: values.category, approval: values.approval, description: values.description },
      // 確認した後に取り崩しを減らしたら、確認していないものとして送る
      acceptsShortage: needsShortageConfirmation && values.acceptsShortage,
    },
  };
}
