import type { ScopeChangeApprovalDto } from '@/applications/plan-change/plan-change-dto';
import type { TaskInputOptions } from '@/applications/task/task-input-options';
import type { BufferProbabilityLevel, BufferRiskStatus } from '@/types/buffer';
import type { BufferItemInput } from './buffer-plan-dto';

/** 確定後のバッファの操作（docs/specs/15-buffer.md 7章）の入力と、画面に渡す内容。日付は UTC 0時の ISO 8601 */

type OperationInput = {
  /** 画面を開いたときの計画の版（BufferOperationsDto.planVersion） */
  planVersion: number;
};

/** 「追加」の明細。計画中と同じ明細に加えて、スコープ変更で増えた範囲を比率の対象にできる */
export type BufferAdditionItemInput =
  | BufferItemInput
  | {
      type: 'SCOPE_CHANGE_RATIO';
      title: string;
      /** 対象のスコープ変更（計画変更の記録のID） */
      scopeChangeId: number;
      ratioPct: number;
      ratioReason: string;
      releaseCondition: string | null;
    };

/** 追加 */
export type BufferAdditionInput = OperationInput & {
  item: BufferAdditionItemInput;
  reason: string;
  approver: string;
  approvedOn: string;
};

/** 取り崩し */
export type BufferDrawdownInput = OperationInput & {
  /** 取り崩す工数。作るタスクの基準工数と予定工数になる */
  hours: number;
  cause: { type: 'RISK_OCCURRENCE'; itemId: number } | { type: 'OMISSION' };
  reason: string;
  /** 作るタスク。タスクNoはシステムが決めるので含めない */
  task: {
    name: string;
    phaseId: number;
    /** 担当者（WBS担当者のID）。未割当なら null */
    assigneeId: number | null;
    /** 予定日程。基準日程にも使う */
    startDate: string;
    endDate: string;
  };
  /** バッファ残を超えることを確認したか */
  acceptsShortage: boolean;
};

/** 取り崩しの取り消し */
export type BufferDrawdownCancelInput = OperationInput & {
  /** 取り消す取り崩しの記録（台帳の記録のID） */
  drawdownEntryId: number;
  /** 取り消しの理由。タスクを残すときは、計画変更の記録の説明にも使う */
  reason: string;
  /**
   * 作ったタスクの扱い。残すときは、スコープ変更の記録に付け替える
   * （ほかの区分では、工数が増えるタスクの追加を登録できない）
   */
  task: { handling: 'DELETE' } | { handling: 'RECLASSIFY'; approval: ScopeChangeApprovalDto };
};

/** 解放 */
export type BufferReleaseInput = OperationInput & {
  itemId: number;
  hours: number;
  reason: string;
};

/** 見直し */
export type BufferRiskReviewInput = OperationInput & {
  itemId: number;
  status: BufferRiskStatus;
  probabilityLevel: BufferProbabilityLevel;
};

/** 操作の画面に必要な情報。量はすべて工数 */
export type BufferOperationsDto = TaskInputOptions & {
  planVersion: number;
  balance: {
    securedHours: number;
    drawnHours: number;
    releasedHours: number;
    /** 未使用の枠。取り崩せる上限 */
    unusedHours: number;
    overrunHours: number;
    /** バッファ残。取り崩しがこれを超えるときは警告する */
    remainingHours: number;
  };
  /** 見直し（リザーブ分析） */
  reserve: {
    /** 残っているリスク */
    requiredHours: number;
    /** バッファ残 − 残っているリスク。マイナスなら足りない */
    differenceHours: number;
  };
  /** 明細ごとの、解放済みの工数、現在の必要量、解放できる上限 */
  items: { itemId: number; releasedHours: number; requiredHours: number; releasableHours: number }[];
  /** 「追加」の対象に選べるスコープ変更（新しい順） */
  scopeChanges: {
    id: number;
    changedOn: string;
    description: string;
    deltaHours: number;
    /** 増えた範囲のバッファを、もう追加したか */
    hasBuffer: boolean;
  }[];
};
