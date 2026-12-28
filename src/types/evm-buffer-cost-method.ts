/**
 * バッファの金額換算に使う単価の決め方
 * バッファ計画の確定時に換算単価を決めて固定するときに使う（docs/specs/15-buffer.md 10章）。
 * 旧方式の「BACに含めない（EXCLUDE）」は廃止した（バッファは常に BAC に含めないため）。
 */

/**
 * Prisma の EvmBufferCostMethod enum と値を一致させた独立 union 型。
 * Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */
export const EVM_BUFFER_COST_METHODS = ['AVERAGE_RATE', 'DEFAULT_RATE'] as const;
export type EvmBufferCostMethod = (typeof EVM_BUFFER_COST_METHODS)[number];

export const EVM_BUFFER_COST_METHOD_LABELS: Record<EvmBufferCostMethod, string> = {
  AVERAGE_RATE: 'WBS平均単価',
  DEFAULT_RATE: 'デフォルト単価',
};
