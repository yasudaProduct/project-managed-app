import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { IPlanChangeRepository } from '@/applications/plan-change/iplan-change-repository';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';

/** バッファ計画が未確定（台帳が空）のリポジトリ。バッファを扱わない EVM のテストで使う */
export function createUnconfirmedBufferPlanRepository(): IBufferPlanRepository {
  return {
    findLedgerByWbsId: async () => new BufferLedger([]),
  } as unknown as IBufferPlanRepository;
}

/** 計画変更の記録がないリポジトリ。計画変更を扱わない EVM のテストで使う */
export function createEmptyPlanChangeRepository(): IPlanChangeRepository {
  return { findByWbsId: async () => [], register: async () => false };
}
