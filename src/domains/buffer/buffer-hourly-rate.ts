import type { EvmBufferCostMethod } from '@/types/evm-buffer-cost-method';

/**
 * バッファを金額に換算する単価を決める（docs/specs/15-buffer.md 10章）。
 * 確定時にこの値を固定して記録する。円未満は四捨五入する。
 * @param assigneeRates WBS 担当者の単価（円/h）
 */
export function resolveBufferHourlyRate(
  method: EvmBufferCostMethod,
  assigneeRates: ReadonlyArray<number>,
  defaultRate: number
): number {
  if (method === 'DEFAULT_RATE' || assigneeRates.length === 0) return defaultRate;
  return Math.round(assigneeRates.reduce((sum, rate) => sum + rate, 0) / assigneeRates.length);
}
