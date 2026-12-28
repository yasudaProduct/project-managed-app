import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import { EvmService } from '@/applications/evm/evm-service';
import { serializeEvmDashboardData } from '@/applications/evm/evm-dashboard-dto';
import type { IWbsEvmRepository, WbsEvmData } from '@/applications/evm/iwbs-evm-repository';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import type { IPlanChangeRepository } from '@/applications/plan-change/iplan-change-repository';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { TaskEvmData } from '@/domains/evm/task-evm-data';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { addTaskItem, removeTaskItem } from '@/domains/plan-change/plan-change-item';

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
  const entry = (type: BufferLedgerEntry['type'], hours: number, amount: number, id = 1): BufferLedgerEntry =>
    ledgerEntry(type, { id, hours, amount, entryDate: new Date('2025-01-01T00:00:00.000Z') });
  const undrawnLedger = new BufferLedger([entry('CONFIRM', 170, 850000)]);
  const confirmedLedger = new BufferLedger([entry('CONFIRM', 170, 850000), entry('DRAWDOWN', 80, 400000)]);

  const createService = (ledger: BufferLedger, data: WbsEvmData = wbsData, ac = 575, changes: PlanChange[] = []) => {
    const evmRepository = {
      getWbsEvmData: jest.fn().mockResolvedValue(data),
      getActualCostByDate: jest.fn().mockResolvedValue(new Map([['2025-01-20', ac]])),
      getActualCostByTask: jest.fn().mockResolvedValue(new Map()),
      getProgressSnapshots: jest.fn().mockResolvedValue([]),
      getCompanyHolidays: jest.fn().mockResolvedValue([]),
    } as unknown as IWbsEvmRepository;
    const plan = BufferPlan.createFromDb({
      id: 7,
      wbsId: 1,
      items: [],
      confirmation: { initialBacHours: 1000, initialBacAmount: 5000000, hourlyRate: 5000, rateMethod: 'AVERAGE_RATE' },
      version: 1,
    });
    const bufferPlanRepository = {
      findLedgerByWbsId: jest.fn().mockResolvedValue(ledger),
      findByWbsId: jest.fn().mockResolvedValue(plan),
    };
    const planChangeRepository = { findByWbsId: jest.fn().mockResolvedValue(changes) };
    const service = new EvmService(
      evmRepository,
      bufferPlanRepository as unknown as IBufferPlanRepository,
      planChangeRepository as unknown as IPlanChangeRepository
    );
    return { service, bufferPlanRepository, planChangeRepository };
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

  it('バッファの操作のために、現在の出来高・実績とタスクごとの出来高を工数で返す（ダッシュボードと同じ値）', async () => {
    const { service } = createService(confirmedLedger);

    const progress = await service.getCurrentProgressHours(1);

    const { currentMetrics } = await service.getEvmDashboardData(1);
    expect(progress.earnedHours).toBeCloseTo(currentMetrics.ev, 5);
    expect(progress.actualHours).toBe(575);
    expect(progress.tasks).toEqual([
      { taskId: 1, phaseId: 10, baseManHours: 1080, earnedHours: expect.closeTo(540, 5) },
    ]);
  });

  // docs/specs/15-buffer.md 8章。当初BAC 1,000h → 現在 1,080h
  describe('BAC の内訳', () => {
    const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
    const baseline = (manHours: number) => ({ startDate: d('2025-01-06'), endDate: d('2025-01-10'), manHours });
    const base = { wbsId: 1, confirmationEntryId: 1, changedOn: d('2025-01-10'), source: 'SCREEN', registeredBy: 'pm-1' } as const;
    const scopeChangeOf = (id: number, confirmationEntryId: number) =>
      PlanChange.createFromDb({
        ...base,
        id,
        confirmationEntryId,
        category: 'SCOPE_CHANGE',
        approval: { isPaid: false, approver: '部門長', approvedOn: d('2025-01-09') },
        description: '帳票の追加',
        items: [addTaskItem({ taskNo: 'D1-0002', taskName: '帳票', baseline: baseline(90) })],
      });
    const scopeChange = scopeChangeOf(11, 1);
    const correction = PlanChange.createFromDb({
      ...base,
      id: 12,
      category: 'CORRECTION',
      approval: null,
      description: '重複の削除',
      items: [removeTaskItem({ taskId: 3, taskNo: 'D1-0003', name: '重複', baseline: baseline(10), isStarted: false, isDrawnDown: false })],
    });
    const beforeReconfirmation = scopeChangeOf(10, 99); // 確定し直す前の記録
    const changes = [beforeReconfirmation, scopeChange, correction];
    // 取り崩し 80h のうち 20h は取り消した
    const drawdown = (id: number, hours: number) =>
      ledgerEntry('DRAWDOWN', {
        id,
        hours,
        entryDate: d('2025-01-08'),
        reason: '仕様の遅れ',
        cause: 'RISK_OCCURRENCE',
        itemId: 2,
        task: { taskId: id * 10, taskNo: `D1-00${id}`, name: '連携処理の作り直し' },
      });
    const drawnLedger = new BufferLedger([
      entry('CONFIRM', 170, 850000),
      drawdown(51, 60),
      drawdown(52, 20),
      ledgerEntry('DRAWDOWN_CANCEL', { id: 53, hours: 20, canceledEntryId: 52 }),
    ]);
    const breakdown = {
      initialHours: 1000,
      drawdown: { hours: 0, entries: [] },
      categories: [
        {
          category: 'SCOPE_CHANGE',
          deltaHours: 90,
          changes: [
            { id: 11, changedOn: '2025-01-10T00:00:00.000Z', deltaHours: 90, description: '帳票の追加', approval: { isPaid: false, approver: '部門長' } },
          ],
        },
        { category: 'REPLAN', deltaHours: 0, changes: [] },
        {
          category: 'CORRECTION',
          deltaHours: -10,
          changes: [{ id: 12, changedOn: '2025-01-10T00:00:00.000Z', deltaHours: -10, description: '重複の削除', approval: null }],
        },
      ],
      currentHours: 1080,
      unexplainedHours: 0,
    };

    it('有効な確定に対する計画変更だけで、当初BACからの差を説明する', async () => {
      const { service } = createService(undrawnLedger, wbsData, 575, changes);

      const result = await service.getEvmDashboardData(1);

      expect(result.bacBreakdown).toEqual(breakdown);
      expect(serializeEvmDashboardData(result).bacBreakdown).toEqual(breakdown);
    });

    it('取り崩しは、取り消していないものだけを、作ったタスクと一緒に示す', async () => {
      const data = { ...wbsData, totalBaseManHours: 1140 };
      const { service } = createService(drawnLedger, data, 575, changes);

      expect((await service.getEvmDashboardData(1)).bacBreakdown).toEqual({
        ...breakdown,
        drawdown: {
          hours: 60,
          entries: [
            {
              id: 51,
              entryDate: '2025-01-08T00:00:00.000Z',
              hours: 60,
              cause: 'RISK_OCCURRENCE',
              reason: '仕様の遅れ',
              taskNo: 'D1-0051',
              taskName: '連携処理の作り直し',
            },
          ],
        },
        currentHours: 1140,
      });
    });

    it('金額モードでも、工数で示す', async () => {
      const { service } = createService(undrawnLedger, wbsData, 575 * 5000, changes);

      expect((await service.getEvmDashboardData(1, { calculationMode: 'cost' })).bacBreakdown).toEqual(breakdown);
    });

    it('記録のない変更があれば、理由の記録がない差として示す', async () => {
      const { service } = createService(undrawnLedger, wbsData, 575, [scopeChange]);

      expect((await service.getEvmDashboardData(1)).bacBreakdown).toMatchObject({ currentHours: 1080, unexplainedHours: -10 });
    });

    it('未確定のときと、フェーズを指定したときは、内訳を出さない', async () => {
      const unconfirmed = createService(new BufferLedger([]));
      expect((await unconfirmed.service.getEvmDashboardData(1)).bacBreakdown).toBeNull();
      expect(unconfirmed.planChangeRepository.findByWbsId).not.toHaveBeenCalled();

      const { service } = createService(confirmedLedger, wbsData, 575, changes);
      expect((await service.getEvmDashboardData(1, { phaseId: 10 })).bacBreakdown).toBeNull();
    });
  });
});
