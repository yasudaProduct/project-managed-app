import type { PlanChangeInput } from '@/applications/plan-change/plan-change-dto';
import type { BufferDrawdownInput } from '@/applications/buffer/buffer-operation-dto';

/** 確定後のインポートで追加するタスク1件の扱い。manHours は、プレビューで確認した基準工数 */
export type WbsImportAddition = { taskNo: string; manHours: number } & (
  | { handling: 'PLAN_CHANGE' }
  | ({ handling: 'DRAWDOWN' } & Pick<BufferDrawdownInput, 'cause' | 'reason'>)
  /** 追加しない（Excelには残っているが、システムでは不要になった行など） */
  | { handling: 'SKIP' }
);

/**
 * バッファ計画の確定後のインポートについて、プレビューで決めた内容。
 * 選んだ削除は、確定前と同じ confirmedDeletedTaskNos で渡す
 */
export type WbsImportDecision = {
  /** プレビューを開いたときの、バッファ計画の版 */
  planVersion: number;
  /** 追加できるタスクのすべてについて、1件ずつ決めた扱い */
  additions: WbsImportAddition[];
  /** 計画変更として追加・削除するタスクの理由（まとめて1件）。どちらもなければ null */
  planChange: Pick<PlanChangeInput, 'category' | 'approval' | 'description'> | null;
  /** 取り崩しの合計がバッファ残を超えることを確認済みか */
  acceptsShortage: boolean;
};

/**
 * ジョブのoptionsから、プレビューで決めた内容を取り出す。
 * 値はジョブを作るときに検証済みなので、ここでは内容があるかどうかだけを見る。
 */
export function resolveWbsImportDecision(
  options: Record<string, unknown> | undefined
): WbsImportDecision | undefined {
  const decision = options?.decision;
  return isDecision(decision) ? decision : undefined;
}

function isDecision(value: unknown): value is WbsImportDecision {
  return (
    typeof value === 'object' &&
    value !== null &&
    'planVersion' in value &&
    'additions' in value &&
    Array.isArray(value.additions) &&
    'planChange' in value
  );
}
