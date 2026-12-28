import type {
  BufferLedgerEntryType,
  BufferPlanStatus,
  BufferProbabilityLevel,
  BufferProbabilityPcts,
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
    }
  | {
      type: 'RATIO';
      phaseId: number | null;
      /** 対象の工程名。WBS 全体なら null */
      phaseName: string | null;
      targetHours: number;
      ratioPct: number;
      ratioReason: string;
    }
);

export type BufferLedgerEntryDto = {
  id: number;
  type: BufferLedgerEntryType;
  /** 日付のみ（UTC 0時の ISO 8601） */
  entryDate: string;
  hours: number;
  amount: number;
  reason: string | null;
  /** 判断者の表示名 */
  decidedBy: string;
};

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
