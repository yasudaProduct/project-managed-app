import { EvmService } from '@/applications/evm/evm-service';
import { serializeEvmDashboardData } from '@/applications/evm/evm-dashboard-dto';
import type { IWbsEvmRepository, WbsEvmData } from '@/applications/evm/iwbs-evm-repository';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import { TaskEvmData } from '@/domains/evm/task-evm-data';

/** EVM ダッシュボードに渡すバッファの消化と判定（docs/specs/15-buffer.md 7.2・9章。数値は付録の計算例） */
describe('EvmService: バッファの消化', () => {
  // BAC 1,080h・進捗50% → EV 540h。実績 575h
  const wbsData: WbsEvmData = {
    wbsId: 1,
    projectId: 'p1',
    projectName: 'テスト',
    totalPlannedManHours: 1080,
    totalBaseManHours: 1080,
    tasks: [
      new TaskEvmData(
        1, 'D1-0001', 'タスク', new Date('2025-01-01'), new Date('2025-01-31'), new Date('2025-01-01'),
        new Date('2025-01-31'), new Date('2025-01-01'), null, 1080, 1080, 575, 'IN_PROGRESS', 50, 5000, 50,
        { phaseId: 10, phaseName: '設計', assigneeId: null, assigneeName: null }
      ),
    ],
    settings: null,
  };
  const entry = (type: BufferLedgerEntry['type'], hours: number, amount: number): BufferLedgerEntry => ({
    type, hours, amount, entryDate: new Date('2025-01-01T00:00:00.000Z'), reason: null, decidedBy: 'pm-1',
  });
  const confirmedLedger = new BufferLedger([entry('CONFIRM', 170, 850000), entry('DRAWDOWN', 80, 400000)]);

  const createService = (ledger: BufferLedger, data: WbsEvmData = wbsData, ac = 575) => {
    const evmRepository = {
      getWbsEvmData: jest.fn().mockResolvedValue(data),
      getActualCostByDate: jest.fn().mockResolvedValue(new Map([['2025-01-20', ac]])),
      getActualCostByTask: jest.fn().mockResolvedValue(new Map()),
      getProgressSnapshots: jest.fn().mockResolvedValue([]),
      getCompanyHolidays: jest.fn().mockResolvedValue([]),
    } as unknown as IWbsEvmRepository;
    const bufferPlanRepository = { findLedgerByWbsId: jest.fn().mockResolvedValue(ledger) };
    const service = new EvmService(evmRepository, bufferPlanRepository as unknown as IBufferPlanRepository);
    return { service, bufferPlanRepository };
  };

  it('確定後は、台帳と現在の超過から消化率と判定を出す', async () => {
    const { service } = createService(confirmedLedger);

    const { buffer } = await service.getEvmDashboardData(1);

    expect(buffer).toMatchObject({
      status: 'CONFIRMED',
      secured: 170,
      unused: 90,
      overrun: 35,
      remaining: 55,
      consumed: 115,
      zone: 'warning',
      healthyMarginPt: 0,
      criticalMarginPt: 20,
    });
    expect(buffer).toHaveProperty('consumptionPct', expect.closeTo(67.6, 1));
    expect(buffer).toHaveProperty('progressPct', expect.closeTo(50, 5));
  });

  it('BAC にはバッファを含めない', async () => {
    const { service } = createService(confirmedLedger);

    expect((await service.getEvmDashboardData(1)).currentMetrics.bac).toBe(1080);
  });

  it('金額モードでは、台帳の金額と金額の超過で計算する', async () => {
    const { service } = createService(confirmedLedger, wbsData, 575 * 5000);

    const { buffer } = await service.getEvmDashboardData(1, { calculationMode: 'cost' });

    expect(buffer).toMatchObject({ secured: 850000, unused: 450000, overrun: 175000, remaining: 275000, zone: 'warning' });
  });

  it('判定の境界は、プロジェクト設定の値を使う', async () => {
    const settings = {
      projectId: 'p1',
      progressMeasurementMethod: 'SELF_REPORTED' as const,
      forecastCalculationMethod: 'REALISTIC' as const,
      evmForecastMethod: 'CPI_ONLY' as const,
      bufferHealthyMarginPt: 0,
      bufferCriticalMarginPt: 10,
    };
    const { service } = createService(confirmedLedger, { ...wbsData, settings });

    expect((await service.getEvmDashboardData(1)).buffer).toMatchObject({ zone: 'critical', criticalMarginPt: 10 });
  });

  it('未確定（確定の取り消し後を含む）なら、消化も判定も出さない', async () => {
    const canceled = new BufferLedger([entry('CONFIRM', 170, 850000), entry('CONFIRM_CANCEL', 170, 850000)]);

    for (const ledger of [new BufferLedger([]), canceled]) {
      const { service } = createService(ledger);
      expect((await service.getEvmDashboardData(1)).buffer).toEqual({ status: 'UNCONFIRMED' });
    }
  });

  it('フェーズを指定したときは、バッファを扱わない', async () => {
    const { service, bufferPlanRepository } = createService(confirmedLedger);

    expect((await service.getEvmDashboardData(1, { phaseId: 10 })).buffer).toBeNull();
    expect(bufferPlanRepository.findLedgerByWbsId).not.toHaveBeenCalled();
  });

  it('画面に渡すデータに、バッファの状態を含める', async () => {
    const { service } = createService(confirmedLedger);
    const result = await service.getEvmDashboardData(1);

    expect(serializeEvmDashboardData(result).buffer).toEqual(result.buffer);
  });
});
