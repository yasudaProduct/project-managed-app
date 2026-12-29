import { container } from '@/lib/inversify.config';
import { SYMBOL } from '@/types/symbol';
import type { IEvmService } from '@/applications/evm/evm-service';
import type { IWbsEvmRepository } from '@/applications/evm/iwbs-evm-repository';
import type { IWbsQueryRepository } from '@/applications/wbs/query/iwbs-query-repository';
import type { IForecastApplicationService } from '@/applications/forecast/forecast-application-service';
import type { ITaskApplicationService } from '@/applications/task/task-application-service';
import type { IEstimationAccuracyQueryRepository } from '@/applications/estimation-accuracy/iestimation-accuracy-query-repository';
import type { IQueryBus } from '@/applications/shared/cqrs/base-classes';
import { GetWbsTaskSummaryQuery } from '@/applications/wbs/query/get-wbs-task-summary-query';
import type { WbsTaskSummaryResult } from '@/applications/wbs/query/wbs-task-summary-result';
import { GetWbsSummaryQuery } from '@/applications/wbs/query/get-wbs-summary-query';
import type { WbsSummaryResult } from '@/applications/wbs/query/wbs-summary-result';
import { AllocationCalculationMode } from '@/applications/wbs/query/allocation-calculation-mode';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * 基準（KIJUN）・予定（YOTEI）が未設定のタスクの扱い（docs/specs/02-evm.md 9章）を、
 * 実際のクエリ（getWbsTasks）を通して確認する。
 *
 * 「未設定」と「明示的な 0h」はクエリの結果でしか区別できず、
 * クエリをモックする単体テストでは確認できないため、実DBで検証する。
 */

const YOTEI_START = new Date('2025-06-02T00:00:00.000Z');
const YOTEI_END = new Date('2025-06-13T00:00:00.000Z');
const KIJUN_START = new Date('2025-05-12T00:00:00.000Z');
const KIJUN_END = new Date('2025-05-23T00:00:00.000Z');
/** すべての期間が終わったあとの評価日 */
const EVALUATION_DATE = new Date('2025-07-01T00:00:00.000Z');

/** 期間に登録する通常工数。null は「期間はあるが工数の行がない」ことを表す */
type PeriodKosu = number | null;

/** 期間ごとの工数。キーを省略すると期間そのものを作らない */
async function createTask(
  taskNo: string,
  kosu: { kijun?: PeriodKosu; yotei?: PeriodKosu },
  status: 'NOT_STARTED' | 'COMPLETED' = 'NOT_STARTED'
): Promise<number> {
  const toPeriod = (type: 'KIJUN' | 'YOTEI', startDate: Date, endDate: Date, value: PeriodKosu) => ({
    type,
    startDate,
    endDate,
    kosus: {
      create:
        value === null
          ? []
          : [{ wbsId: testIds.wbsId, kosu: value, type: 'NORMAL' as const }],
    },
  });

  const task = await global.prisma.wbsTask.create({
    data: {
      taskNo,
      wbsId: testIds.wbsId,
      phaseId: testIds.phaseId,
      name: `基準の代用テスト ${taskNo}`,
      status,
      progressRate: 0,
      periods: {
        create: [
          ...(kosu.kijun !== undefined
            ? [toPeriod('KIJUN', KIJUN_START, KIJUN_END, kosu.kijun)]
            : []),
          ...(kosu.yotei !== undefined
            ? [toPeriod('YOTEI', YOTEI_START, YOTEI_END, kosu.yotei)]
            : []),
        ],
      },
    },
  });
  return task.id;
}

describe('基準（KIJUN）・予定（YOTEI）が未設定のタスクの扱い', () => {
  let queryRepository: IWbsQueryRepository;
  let evmRepository: IWbsEvmRepository;
  let evmService: IEvmService;

  beforeAll(async () => {
    queryRepository = container.get<IWbsQueryRepository>(SYMBOL.IWbsQueryRepository);
    evmRepository = container.get<IWbsEvmRepository>(SYMBOL.IWbsEvmRepository);
    evmService = container.get<IEvmService>(SYMBOL.IEvmService);
    await seedTestProject(global.prisma);
  });

  afterEach(async () => {
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId: testIds.wbsId } });
    // 期間・工数はタスクの削除に連動して消える（onDelete: Cascade）
    await global.prisma.wbsTask.deleteMany({ where: { wbsId: testIds.wbsId } });
  });

  afterAll(async () => {
    await cleanupTestData(global.prisma);
  });

  /** 登録した唯一のタスクについて、クエリの結果・EVMのタスク・BACを取得する */
  async function fetchSingleTask() {
    const [row] = await queryRepository.getWbsTasks(testIds.wbsId);
    const [evmTask] = await evmRepository.getTasksEvmData(testIds.wbsId);
    const metrics = await evmService.calculateCurrentEvmMetrics(testIds.wbsId, EVALUATION_DATE);
    return { row, evmTask, metrics };
  }

  describe('基準工数', () => {
    it('KIJUN期間がないタスクは、予定工数・予定日付で代用してBACに計上する', async () => {
      await createTask('BF-001', { yotei: 10 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.kijunKosu).toBeNull();
      expect(row.yoteiKosu).toBe(10);
      expect(evmTask.baseManHours).toBe(10);
      expect(evmTask.baseStartDate).toEqual(YOTEI_START);
      expect(evmTask.baseEndDate).toEqual(YOTEI_END);
      expect(metrics.bac).toBe(10);
      expect(metrics.pv_base).toBe(10);
    });

    it('KIJUN期間はあるが工数の行がないタスクは、予定工数で代用してBACに計上する', async () => {
      await createTask('BF-002', { kijun: null, yotei: 10 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.kijunKosu).toBeNull();
      expect(evmTask.baseManHours).toBe(10);
      // 基準日付は登録されているので、代用せずそのまま使う
      expect(evmTask.baseStartDate).toEqual(KIJUN_START);
      expect(evmTask.baseEndDate).toEqual(KIJUN_END);
      expect(metrics.bac).toBe(10);
    });

    it('KIJUNの工数が0hのタスクは、代用せず明示的な基準0として扱う', async () => {
      await createTask('BF-003', { kijun: 0, yotei: 10 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.kijunKosu).toBe(0);
      expect(evmTask.baseManHours).toBe(0);
      expect(evmTask.plannedManHours).toBe(10);
      expect(metrics.bac).toBe(0);
    });

    it('KIJUNの工数があるタスクは、予定工数ではなく基準工数をBACに計上する', async () => {
      await createTask('BF-004', { kijun: 20, yotei: 10 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.kijunKosu).toBe(20);
      expect(evmTask.baseManHours).toBe(20);
      expect(metrics.bac).toBe(20);
    });
  });

  describe('予定工数', () => {
    it('YOTEI期間がないタスクは、基準工数・基準日付を予定として扱う', async () => {
      await createTask('BF-005', { kijun: 20 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.yoteiKosu).toBeNull();
      expect(evmTask.plannedManHours).toBe(20);
      expect(evmTask.plannedStartDate).toEqual(KIJUN_START);
      expect(evmTask.plannedEndDate).toEqual(KIJUN_END);
      expect(metrics.pv).toBe(20);
      expect(metrics.bac).toBe(20);
    });

    it('YOTEIの工数が0hのタスクは、基準工数で代用せず0のまま扱う', async () => {
      await createTask('BF-006', { kijun: 20, yotei: 0 });

      const { row, evmTask, metrics } = await fetchSingleTask();

      expect(row.yoteiKosu).toBe(0);
      expect(evmTask.plannedManHours).toBe(0);
      expect(metrics.pv).toBe(0);
      expect(metrics.bac).toBe(20);
    });
  });

  it('基準も予定もないタスクは、基準工数・予定工数とも0としてBACに影響しない', async () => {
    await createTask('BF-007', {});

    const { row, evmTask, metrics } = await fetchSingleTask();

    expect(row.kijunKosu).toBeNull();
    expect(row.yoteiKosu).toBeNull();
    expect(evmTask.baseManHours).toBe(0);
    expect(evmTask.plannedManHours).toBe(0);
    expect(metrics.bac).toBe(0);
    expect(metrics.pv).toBe(0);
  });

  /**
   * 基準工数を別の経路で求めている箇所も、getWbsTasks と同じ基準工数になること
   */
  describe('getWbsTasks 以外で基準工数を求める箇所', () => {
    const cases: { name: string; kosu: { kijun?: PeriodKosu; yotei: number }; expected: number }[] = [
      { name: 'KIJUN期間なし', kosu: { yotei: 10 }, expected: 10 },
      { name: 'KIJUN期間あり・工数の行なし', kosu: { kijun: null, yotei: 10 }, expected: 10 },
      { name: 'KIJUN 0h', kosu: { kijun: 0, yotei: 10 }, expected: 0 },
    ];

    it.each(cases)(
      '進捗スナップショット（$name）：記録した基準工数から求めた時系列のBACが、現在のBACと一致する',
      async ({ kosu, expected }) => {
        const taskAppService = container.get<ITaskApplicationService>(SYMBOL.ITaskApplicationService);
        const id = await createTask('BF-201', kosu);

        // 進捗だけを更新する（期間・工数は変えない）。このときスナップショットが記録される
        const updated = await taskAppService.updateTask({
          wbsId: testIds.wbsId,
          updateTask: {
            id,
            taskNo: 'BF-201',
            name: '基準の代用テスト BF-201',
            status: 'IN_PROGRESS',
            phaseId: testIds.phaseId,
            progressRate: 50,
          },
        });
        expect(updated.success).toBe(true);

        const now = new Date();
        const snapshots = await evmRepository.getProgressSnapshots(testIds.wbsId, now);
        const [asOf] = await evmService.getEvmTimeSeries(testIds.wbsId, now, now, 'daily');
        const current = await evmService.calculateCurrentEvmMetrics(testIds.wbsId, now);

        expect(snapshots.map((s) => s.baseManHours)).toEqual([expected]);
        expect(asOf.bac).toBe(expected);
        expect(current.bac).toBe(expected);
      }
    );

    it.each(cases)('見積精度（$name）：EVMのBACと同じ基準工数を使う', async ({ kosu, expected }) => {
      const estimationRepository = container.get<IEstimationAccuracyQueryRepository>(
        SYMBOL.IEstimationAccuracyQueryRepository
      );
      await createTask('BF-202', kosu, 'COMPLETED');

      const estimates = (await estimationRepository.listCompletedTaskEstimates()).filter(
        (estimate) => estimate.projectId === testIds.projectId
      );
      const [evmTask] = await evmRepository.getTasksEvmData(testIds.wbsId);

      expect(estimates.map((estimate) => estimate.baselineHours)).toEqual([expected]);
      expect(evmTask.baseManHours).toBe(expected);
    });
  });

  /**
   * getWbsTasks のほかの利用箇所。未設定の工数は、これまでどおり 0 として集計する
   * （EVM と違って予定・基準での代用はしない）。
   */
  describe('getWbsTasks のほかの利用箇所', () => {
    beforeEach(async () => {
      await createTask('BF-101', { yotei: 10 }); // 基準なし
      await createTask('BF-102', { kijun: null, yotei: 10 }); // 基準の工数行なし
      await createTask('BF-103', { kijun: 20, yotei: null }); // 予定の工数行なし
      await createTask('BF-104', { kijun: 20, yotei: 10 }); // 両方あり
      await createTask('BF-105', {}); // 両方なし
    });

    it('WBSヘッダーのサマリー：登録されている工数だけを合計する', async () => {
      const queryBus = container.get<IQueryBus>(SYMBOL.IQueryBus);

      const result = await queryBus.execute<WbsTaskSummaryResult>(
        new GetWbsTaskSummaryQuery(testIds.wbsId)
      );

      expect(result.kijunKosu).toBe(40);
      expect(result.taskKosu).toBe(30);
      expect(result.plannedCompletedKosu).toBe(30);
    });

    it.each([
      AllocationCalculationMode.START_DATE_BASED,
      AllocationCalculationMode.BUSINESS_DAY_ALLOCATION,
    ])('WBSサマリー・月別集計（%s）：未設定の工数は0として集計する', async (mode) => {
      const queryBus = container.get<IQueryBus>(SYMBOL.IQueryBus);

      const result = await queryBus.execute<WbsSummaryResult>(
        new GetWbsSummaryQuery(testIds.projectId, testIds.wbsId, mode)
      );

      expect(result.phaseTotal.plannedHours).toBe(30);
      expect(result.assigneeTotal.plannedHours).toBe(30);
      for (const summary of [result.monthlyAssigneeSummary, result.monthlyPhaseSummary]) {
        expect(summary?.grandTotal.plannedHours).toBeCloseTo(30);
        // 月別集計の基準は、予定の期間があるタスク（BF-103・BF-104）だけが対象
        expect(summary?.grandTotal.baselineHours).toBeCloseTo(40);
        expect(summary?.grandTotal.forecastHours).toBeCloseTo(30);
      }
    });

    it('見通し工数：予定工数が未設定のタスクは予定0hとして計算する', async () => {
      const forecastService = container.get<IForecastApplicationService>(
        SYMBOL.IForecastApplicationService
      );

      const results = await forecastService.calculateTasksForecast(testIds.wbsId);

      expect(results.map((r) => [r.plannedHours, r.forecastHours])).toEqual([
        [10, 10],
        [10, 10],
        [0, 0],
        [10, 10],
        [0, 0],
      ]);
    });
  });
});
