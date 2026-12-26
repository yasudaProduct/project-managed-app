/**
 * バッファの金額換算に使う単価の決め方
 * バッファ計画の確定時に換算単価を決めて固定するときに使う（docs/specs/15-buffer.md 10章）。
 * 旧方式の「BACに含めない（EXCLUDE）」は廃止した（バッファは常に BAC に含めないため）。
 * 画面での設定は、バッファ計画の実装（docs/plans/buffer-implementation-roadmap.md 段階4）で出し直す。
 */

/**
 * Prisma の EvmBufferCostMethod enum と値を一致させた独立 union 型。
 * Prisma enum との相互変換は Infrastructure 層でのみ行う。
 */
export type EvmBufferCostMethod = 'AVERAGE_RATE' | 'DEFAULT_RATE';
