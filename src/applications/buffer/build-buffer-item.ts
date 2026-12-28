import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';
import type { Phase } from '@/domains/phase/phase';
import type { BufferProbabilityPcts } from '@/types/buffer';
import type { BufferItemInput } from './buffer-plan-dto';

/** 入力から明細を組み立てる（計画中の明細の登録・更新と、確定後の「追加」で共用する） */
export function buildBufferItem(
  input: BufferItemInput,
  context: {
    /** この WBS の工程 */
    phases: ReadonlyArray<Phase>;
    /** 今のシステム設定の発生確率 */
    probabilityPcts: BufferProbabilityPcts;
    /** 更新前の明細。新しい明細では省略する */
    current?: BufferItem;
  }
): BufferItem {
  const { current } = context;
  if (input.type === 'RISK') {
    // 段階を変えない更新では、登録した時点の値を保つ
    const isSameLevel = current?.type === 'RISK' && current.probabilityLevel === input.probabilityLevel;
    return RiskBufferItem.create({
      ...input,
      id: current?.id,
      probabilityPct: isSameLevel ? current.probabilityPct : context.probabilityPcts[input.probabilityLevel],
    });
  }
  if (input.phaseId !== null && !context.phases.some((phase) => phase.id === input.phaseId)) {
    throw new BufferRuleError('対象の工程がこのWBSにありません');
  }
  return RatioBufferItem.create({ ...input, id: current?.id });
}
