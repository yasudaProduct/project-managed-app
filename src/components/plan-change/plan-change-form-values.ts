import type { PlanChangeTaskDto, TaskBaselineDto } from "@/applications/plan-change/plan-change-dto";
import type { PlanChangeCategory, PlanChangeItemType } from "@/types/plan-change";
import { utcDateKey } from "@/utils/date-util";
import { EMPTY_APPROVAL, type ScopeChangeApprovalFormValues } from "./scope-change-approval-fields";

/** 登録フォームの値。日付（YYYY/MM/DD）と工数は、入力欄の文字列のまま持つ */
export type PlanChangeFormValues = {
  category: PlanChangeCategory | "";
  /** スコープ変更のときだけ入力する */
  approval: ScopeChangeApprovalFormValues;
  description: string;
  items: PlanChangeItemFormValues[];
};

/** タスク1件分の変更。種類によって使わない項目は、送信するときに取り除く */
export type PlanChangeItemFormValues = {
  type: PlanChangeItemType;
  /** 削除・基準の変更の対象 */
  taskId: number | null;
  /** 以下の3つは追加するタスクの項目 */
  name: string;
  phaseId: number | null;
  assigneeId: number | null;
  /** 追加・基準の変更の、変更後の基準 */
  baseline: BaselineFormValues;
};

type BaselineFormValues = { startDate: string; endDate: string; manHours: string };

const EMPTY_BASELINE: BaselineFormValues = { startDate: "", endDate: "", manHours: "" };

export const EMPTY_FORM_VALUES: PlanChangeFormValues = {
  category: "",
  approval: EMPTY_APPROVAL,
  description: "",
  items: [],
};

export function createItemFormValues(type: PlanChangeItemType): PlanChangeItemFormValues {
  return { type, taskId: null, name: "", phaseId: null, assigneeId: null, baseline: EMPTY_BASELINE };
}

export function toBaselineFormValues({ startDate, endDate, manHours }: TaskBaselineDto): BaselineFormValues {
  return { startDate: toSlashYmd(startDate), endDate: toSlashYmd(endDate), manHours: String(manHours) };
}

/** 入力の途中でも求められる、工数の増減（未入力の分は 0h とみなす） */
export function calculateItemDelta(
  { type, taskId, baseline }: PlanChangeItemFormValues,
  tasks: ReadonlyArray<PlanChangeTaskDto>
): number {
  const before = type === "ADD" ? 0 : (tasks.find((task) => task.taskId === taskId)?.baseline.manHours ?? 0);
  if (type === "REMOVE") return -before;
  // 対象のタスクを選ぶまでは、増減がないものとして扱う
  if (type === "BASELINE_CHANGE" && taskId === null) return 0;
  return (Number(baseline.manHours) || 0) - before;
}

/** 日付入力の値（YYYY/MM/DD）。送信するときの utcDateFromSlashYmd と対になる */
function toSlashYmd(iso: string): string {
  return utcDateKey(new Date(iso)).replace(/-/g, "/");
}
