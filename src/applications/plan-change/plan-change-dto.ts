import type { TaskInputOptions } from '@/applications/task/task-input-options';
import type { BufferDrawdownCause } from '@/types/buffer';
import type { PlanChangeCategory, PlanChangeItemType, PlanChangeSource } from '@/types/plan-change';

/** タスクの基準。日付は UTC 0時の ISO 8601 */
export type TaskBaselineDto = {
  startDate: string;
  endDate: string;
  manHours: number;
};

/** タスク1件分の変更の入力。タスクNoはシステムが決めるので含めない */
export type PlanChangeItemInput =
  | {
      type: 'ADD';
      name: string;
      phaseId: number;
      /** 担当者（WBS担当者のID）。未割当なら null */
      assigneeId: number | null;
      /** 予定も、この値で作る */
      baseline: TaskBaselineDto;
    }
  | { type: 'REMOVE'; taskId: number }
  | { type: 'BASELINE_CHANGE'; taskId: number; baseline: TaskBaselineDto };

export type PlanChangeInput = {
  /** 画面を開いたときの計画の版（PlanChangeOverviewDto.planVersion） */
  planVersion: number;
  category: PlanChangeCategory;
  /** スコープ変更では必須。それ以外では null */
  approval: ScopeChangeApprovalDto | null;
  description: string;
  items: PlanChangeItemInput[];
};

export type ScopeChangeApprovalDto = {
  /** 有償なら true、無償なら false */
  isPaid: boolean;
  approver: string;
  /** 日付のみ（UTC 0時の ISO 8601） */
  approvedOn: string;
};

/** 計画変更の対象にできる、今のタスク */
export type PlanChangeTaskDto = {
  taskId: number;
  taskNo: string;
  name: string;
  phaseName: string | null;
  baseline: TaskBaselineDto;
  /** 着手済みなら基準は変えられない（削除はできる） */
  isStarted: boolean;
  /** バッファの取り崩しで作ったタスクなら、削除も基準の変更もできない（取り崩しの取り消しで扱う） */
  isDrawnDown: boolean;
};

/** 計画変更の記録1件 */
export type PlanChangeDto = {
  id: number;
  /** 登録日（UTC 0時の ISO 8601） */
  changedOn: string;
  category: PlanChangeCategory;
  approval: ScopeChangeApprovalDto | null;
  description: string;
  source: PlanChangeSource;
  /** 登録者の表示名 */
  registeredBy: string;
  /** 有効な確定に対する変更か。確定し直す前の記録は false で、BAC の内訳に数えない */
  isEffective: boolean;
  deltaHours: number;
  items: {
    type: PlanChangeItemType;
    taskNo: string;
    taskName: string;
    before: TaskBaselineDto | null;
    after: TaskBaselineDto | null;
    deltaHours: number;
  }[];
};

/** 計画変更の画面に必要な情報 */
export type PlanChangeOverviewDto = TaskInputOptions & {
  /** 登録に使う計画の版。未確定なら null（記録は不要で、タスクを直接変えられる） */
  planVersion: number | null;
  tasks: PlanChangeTaskDto[];
  /** 記録（新しい順） */
  changes: PlanChangeDto[];
};

/** BAC の内訳（工数）。当初BAC ＋ 取り崩し ＋ 区分ごとの増減 ＋ 理由の記録がない差 ＝ 現在のBAC */
export type BacBreakdownDto = {
  initialHours: number;
  /** バッファの取り崩し。取り消したものは含まない */
  drawdown: {
    hours: number;
    entries: {
      /** 台帳の記録のID */
      id: number;
      entryDate: string;
      hours: number;
      cause: BufferDrawdownCause;
      reason: string;
      taskNo: string;
      taskName: string;
    }[];
  };
  /** すべての区分（変更がない区分は 0h） */
  categories: {
    category: PlanChangeCategory;
    deltaHours: number;
    changes: {
      id: number;
      changedOn: string;
      deltaHours: number;
      description: string;
      approval: Pick<ScopeChangeApprovalDto, 'isPaid' | 'approver'> | null;
    }[];
  }[];
  currentHours: number;
  /** 0 でなければ、記録を通さない変更があった */
  unexplainedHours: number;
};
