import type {
  BufferDrawdownCause,
  BufferDrawnTaskHandling,
  BufferItemOrigin,
  BufferPlanStatus,
  BufferProbabilityLevel,
  BufferProbabilityPcts,
  BufferReleaseDestination,
  BufferRiskStatus,
} from '@/types/buffer';
import type { EvmBufferCostMethod } from '@/types/evm-buffer-cost-method';

/** 明細の入力。発生確率の%と確保量は、システムが決めるので含めない */
export type BufferItemInput =
  | {
      type: 'RISK';
      title: string;
      riskDescription: string;
      impactHours: number;
      impactBreakdown: string;
      probabilityLevel: BufferProbabilityLevel;
      probabilityReason: string;
      releaseCondition: string;
    }
  | {
      type: 'RATIO';
      title: string;
      /** 対象の工程。null は WBS 全体 */
      phaseId: number | null;
      ratioPct: number;
      ratioReason: string;
      releaseCondition: string | null;
    };

export type BufferItemDto = {
  id: number;
  title: string;
  /** 確保量。計画中は今のタスクから計算した値、確定後は固定した値 */
  securedHours: number;
  releaseCondition: string | null;
  /** 当初の明細か、確定後の「追加」の明細か */
  origin: BufferItemOrigin;
} & (
  | {
      type: 'RISK';
      riskDescription: string;
      impactHours: number;
      impactBreakdown: string;
      probabilityLevel: BufferProbabilityLevel;
      /** 登録した時点の発生確率(%) */
      probabilityPct: number;
      probabilityReason: string;
      status: BufferRiskStatus;
      /** 見直しで更新する、現在の発生確率 */
      currentProbabilityLevel: BufferProbabilityLevel;
      currentProbabilityPct: number;
    }
  | {
      type: 'RATIO';
      phaseId: number | null;
      /** 対象の工程名。WBS 全体なら null */
      phaseName: string | null;
      /** 対象のスコープ変更（計画変更の記録のID）。スコープ変更で増えた範囲の明細だけが持つ */
      scopeChangeId: number | null;
      targetHours: number;
      ratioPct: number;
      ratioReason: string;
    }
);

/** 台帳の記録。種類ごとに、対象の明細や作ったタスクなどを持つ */
export type BufferLedgerEntryDto = {
  id: number;
  /** 日付のみ（UTC 0時の ISO 8601） */
  entryDate: string;
  hours: number;
  amount: number;
  reason: string | null;
  /** 判断者の表示名 */
  decidedBy: string;
} & (
  | { type: 'CONFIRM' | 'CONFIRM_CANCEL' }
  | {
      type: 'ADDITION';
      itemTitle: string;
      approver: string;
      /** 日付のみ（UTC 0時の ISO 8601） */
      approvedOn: string;
    }
  | {
      type: 'DRAWDOWN';
      cause: BufferDrawdownCause;
      /** 発生したリスクの明細の内容。計画漏れなら null */
      itemTitle: string | null;
      taskNo: string;
      taskName: string;
      /** 取り消し済みか */
      isCanceled: boolean;
    }
  | {
      type: 'DRAWDOWN_CANCEL';
      /** 取り消した取り崩しの記録のID */
      canceledEntryId: number;
      taskHandling: BufferDrawnTaskHandling;
    }
  | { type: 'RELEASE'; itemTitle: string; destination: BufferReleaseDestination }
);

export type BufferPlanDto = {
  status: BufferPlanStatus;
  items: BufferItemDto[];
  /** 明細の確保量の合計 */
  securedHours: number;
  /** 今のタスクの基準工数の合計（未設定は予定で代用） */
  bacHours: number;
  /** 確定時に固定した値。計画中は null */
  confirmation: {
    initialBacHours: number;
    initialBacAmount: number;
    hourlyRate: number;
    rateMethod: EvmBufferCostMethod;
  } | null;
  canCancelConfirmation: boolean;
  /** 台帳（古い順） */
  history: BufferLedgerEntryDto[];
  /** 新しい明細に使う発生確率の値 */
  probabilityPcts: BufferProbabilityPcts;
};

/** 確定で固定される値。画面で確認した内容と、確定する時点の内容が同じかどうかの照合にも使う */
export type BufferConfirmationSummary = {
  version: number;
  securedHours: number;
  securedAmount: number;
  initialBacHours: number;
  initialBacAmount: number;
  hourlyRate: number;
};

/** 確定の前に確認してもらう内容 */
export type BufferConfirmationPreview = {
  summary: BufferConfirmationSummary;
  rateMethod: EvmBufferCostMethod;
  /** 予定の値を基準として設定するタスク */
  baselineFills: {
    taskId: number;
    taskNo: string;
    name: string;
    startDate: string;
    endDate: string;
    manHours: number;
  }[];
};
