import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import type { IBufferPlanRepository } from '@/applications/buffer/ibuffer-plan-repository';
import { serializeEvmDashboardData } from '@/applications/evm/evm-dashboard-dto';
import { EvmService } from '@/applications/evm/evm-service';
import type {
  IWbsEvmRepository,
  ProjectSettingsData,
  TaskProgressSnapshotRecord,
  WbsEvmData,
} from '@/applications/evm/iwbs-evm-repository';
import type { IPlanChangeRepository } from '@/applications/plan-change/iplan-change-repository';
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger, type BufferDrawdownEntry, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { TaskEvmData } from '@/domains/evm/task-evm-data';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { addTaskItem, removeTaskItem, type PlanChangeItem } from '@/domains/plan-change/plan-change-item';
import type { EvmCalculationMode } from '@/types/evm';

/**
 * バッファの監視（docs/specs/15-buffer.md 9章）：着地見込み・フィーバーチャートの軌跡・消化の内訳・スコープ追加の注記。
 * 数値は付録の計算例（確保量 170h、取り崩し 80h、EV 540h、AC 575h、BAC 1,080h）
 */
describe('EvmService: バッファの監視', () => {
  const RATE = 5000;
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

  beforeEach(() => {
    // JST では 11/9（月）の朝。UTC ではまだ前日
    jest.useFakeTimers({ now: new Date('2026-11-08T23:30:00.000Z') });
  });
  afterEach(() => jest.useRealTimers());

  const meta = (phaseId: number, phaseName: string) => ({ phaseId, phaseName, assigneeId: null, assigneeName: null });
  const mainTask = new TaskEvmData(
    1, 'D1-0001', '設計', d('2026-10-01'), d('2026-12-25'), d('2026-10-01'), d('2026-12-25'), d('2026-10-01'), null,
    1000, 1000, 560, 'IN_PROGRESS', 54, RATE, 54, meta(10, '設計')
  );
  // 10/28 に取り崩して作ったタスク。未着手
  const drawnTask = new TaskEvmData(
    100, 'D1-0100', '連携処理の作り直し', d('2026-11-02'), d('2026-11-13'), d('2026-11-02'), d('2026-11-13'), null, null,
    80, 80, 0, 'NOT_STARTED', 0, RATE, 0, meta(20, '製造')
  );
  const wbsDataOf = (tasks: TaskEvmData[], settings: ProjectSettingsData | null = null): WbsEvmData => {
    const hours = tasks.reduce((sum, task) => sum + task.baseManHours, 0);
    return { wbsId: 1, projectId: 'p1', projectName: 'テスト', totalPlannedManHours: hours, totalBaseManHours: hours, tasks, settings };
  };
  const snapshot = (task: TaskEvmData, ymd: string, progressRate: number): TaskProgressSnapshotRecord => ({
    taskId: task.taskId,
    taskNo: task.taskNo,
    snapshotAt: new Date(`${ymd}T03:00:00.000Z`),
    progressRate,
    status: progressRate > 0 ? 'IN_PROGRESS' : 'NOT_STARTED',
    plannedManHours: task.plannedManHours,
    baseManHours: task.baseManHours,
    costPerHour: task.costPerHour,
    plannedStart: task.plannedStartDate,
    plannedEnd: task.plannedEndDate,
    baseStart: task.baseStartDate,
    baseEnd: task.baseEndDate,
    actualStart: task.actualStartDate,
    actualEnd: null,
    isRemoved: false,
    phaseId: task.meta?.phaseId ?? null,
  });
  const snapshots = [
    snapshot(mainTask, '2026-10-19', 10),
    snapshot(mainTask, '2026-10-25', 20),
    snapshot(drawnTask, '2026-10-28', 0),
    snapshot(mainTask, '2026-10-30', 40),
  ];
  const actualHoursByDate = [['2026-10-19', 100], ['2026-10-25', 110], ['2026-10-30', 200], ['2026-11-05', 165]] as const;

  const items: BufferItem[] = [
    RatioBufferItem.create({ id: 1, title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績' }),
    RiskBufferItem.create({
      id: 2,
      title: '外部API仕様の確定遅れ',
      riskDescription: '原因 → 事象 → 影響',
      impactHours: 100,
      impactBreakdown: '作り直し 100h',
      probabilityLevel: 'HIGH',
      probabilityPct: 70,
      probabilityReason: '前回も遅れた',
      releaseCondition: '仕様の確定',
    }),
  ];
  const confirm = ledgerEntry('CONFIRM', { id: 50, hours: 170, amount: 170 * 6000, entryDate: d('2026-10-20') });
  const drawdown = (id: number, hours: number, overrides: Partial<BufferDrawdownEntry> = {}) =>
    ledgerEntry('DRAWDOWN', {
      id,
      hours,
      amount: hours * RATE,
      entryDate: d('2026-10-28'),
      cause: 'RISK_OCCURRENCE',
      itemId: 2,
      task: { taskId: 100, taskNo: 'D1-0100', name: '連携処理の作り直し' },
      ...overrides,
    });
  const exampleEntries = [confirm, drawdown(51, 80)];

  type Setup = {
    entries?: BufferLedgerEntry[];
    tasks?: TaskEvmData[];
    settings?: ProjectSettingsData;
    changes?: PlanChange[];
    planItems?: BufferItem[];
    records?: TaskProgressSnapshotRecord[];
    holidays?: Date[];
    actualHours?: ReadonlyArray<readonly [string, number]>;
    actualHoursByTask?: ReadonlyArray<readonly [number | null, number]>;
  };
  const createService = ({
    entries = exampleEntries,
    tasks = [mainTask, drawnTask],
    settings,
    changes = [],
    planItems = items,
    records = snapshots,
    holidays = [],
    actualHours = actualHoursByDate,
    actualHoursByTask = [[1, 560], [null, 15]],
  }: Setup = {}) => {
    const inMode = <K,>(rows: ReadonlyArray<readonly [K, number]>, mode: EvmCalculationMode) =>
      new Map(rows.map(([key, hours]) => [key, mode === 'cost' ? hours * RATE : hours]));
    const evmRepository = {
      getWbsEvmData: jest.fn().mockResolvedValue(wbsDataOf(tasks, settings)),
      getActualCostByDate: jest.fn(async (_wbsId, _from, _to, mode: EvmCalculationMode) => inMode(actualHours, mode)),
      getActualCostByTask: jest.fn(async (_wbsId, _now, mode: EvmCalculationMode) => inMode(actualHoursByTask, mode)),
      getProgressSnapshots: jest.fn().mockResolvedValue(records),
      getCompanyHolidays: jest.fn().mockResolvedValue(holidays),
    };
    const plan = BufferPlan.createFromDb({
      id: 7,
      wbsId: 1,
      items: planItems,
      confirmation: { initialBacHours: 1000, initialBacAmount: 1000 * RATE, hourlyRate: 6000, rateMethod: 'AVERAGE_RATE' },
      version: 1,
    });
    const service = new EvmService(
      evmRepository as unknown as IWbsEvmRepository,
      {
        findLedgerByWbsId: jest.fn().mockResolvedValue(new BufferLedger(entries)),
        findByWbsId: jest.fn().mockResolvedValue(plan),
      } as unknown as IBufferPlanRepository,
      { findByWbsId: jest.fn().mockResolvedValue(changes) } as unknown as IPlanChangeRepository
    );
    return { service, evmRepository };
  };
  const settingsOf = (overrides: Partial<ProjectSettingsData>): ProjectSettingsData => ({
    projectId: 'p1',
    progressMeasurementMethod: 'SELF_REPORTED',
    forecastCalculationMethod: 'REALISTIC',
    evmForecastMethod: 'CPI_ONLY',
    ...overrides,
  });
  const monitor = async (setup?: Setup, options?: { calculationMode?: EvmCalculationMode; phaseId?: number }) =>
    (await createService(setup).service.getEvmDashboardData(1, options)).bufferMonitoring;

  describe('着地見込み', () => {
    const forecast = async (setup?: Setup, calculationMode: EvmCalculationMode = 'hours') =>
      (await createService(setup).service.getEvmDashboardData(1, { calculationMode })).buffer;

    it('未使用の枠から、EAC が BAC を超える見込みの分を引く（付録の例：20h）', async () => {
      expect(await forecast()).toHaveProperty('forecastRemaining', expect.closeTo(20, 5));
    });

    it('金額モードでは、金額で計算する', async () => {
      // 未使用の枠 170h × 6,000円 − 80h × 5,000円 ＝ 620,000円。EAC − BAC ＝ 70h × 5,000円
      expect(await forecast(undefined, 'cost')).toHaveProperty('forecastRemaining', expect.closeTo(270000, 0));
    });

    it('実績があるのに出来高がないときは、EAC を計算できないので見込みを出さない', async () => {
      const notStarted = new TaskEvmData(
        1, 'D1-0001', '設計', d('2026-10-01'), d('2026-12-25'), d('2026-10-01'), d('2026-12-25'), d('2026-10-01'), null,
        1000, 1000, 560, 'IN_PROGRESS', 0, RATE, 0, meta(10, '設計')
      );
      expect(await forecast({ tasks: [notStarted], entries: [confirm] })).toHaveProperty('forecastRemaining', null);
    });
  });

  describe('フィーバーチャートの軌跡', () => {
    const point = (ymd: string, progressPct: number, consumptionPct: number | null, zone: string) => ({
      date: `${ymd}T00:00:00.000Z`,
      progressPct: expect.closeTo(progressPct, 1),
      consumptionPct: consumptionPct === null ? null : expect.closeTo(consumptionPct, 1),
      zone,
    });

    it('確定日から今日（JST）まで、確認日ごとに、その時点の台帳と EVM で計算する', async () => {
      const result = await monitor();

      expect(result?.trajectory).toEqual([
        point('2026-10-20', 10, 0, 'healthy'), // BAC 1,000h。後から取り崩したタスクは、まだ含めない
        point('2026-10-26', 20, 5.9, 'healthy'), // 超過 10h
        point('2026-11-02', 37, 52.9, 'warning'), // 取り崩し 80h ＋ 超過 10h。BAC 1,080h
        point('2026-11-09', 50, 67.6, 'warning'), // 今日
      ]);
    });

    it('最後の点は、カードの現在の値と一致させる', async () => {
      const { buffer, bufferMonitoring } = await createService().service.getEvmDashboardData(1);

      expect(buffer).toMatchObject({
        progressPct: bufferMonitoring?.trajectory.at(-1)?.progressPct,
        consumptionPct: bufferMonitoring?.trajectory.at(-1)?.consumptionPct,
        zone: bufferMonitoring?.trajectory.at(-1)?.zone,
      });
    });

    it('計画変更で追加したタスクも、追加した日より前の点には含めない', async () => {
      const scopeTask = new TaskEvmData(
        200, 'D1-0200', '帳票', d('2026-11-02'), d('2026-11-13'), d('2026-11-02'), d('2026-11-13'), null, null,
        200, 200, 0, 'NOT_STARTED', 0, RATE, 0, meta(20, '製造')
      );
      const change = scopeChangeOf(11, d('2026-11-02'), [
        { ...addTaskItem({ taskNo: 'D1-0200', taskName: '帳票', baseline: baseline(200) }), taskId: 200 },
      ]);
      const result = await monitor({
        tasks: [mainTask, drawnTask, scopeTask],
        records: [...snapshots, snapshot(scopeTask, '2026-11-02', 0)],
        changes: [change],
      });

      expect(result?.trajectory.map(({ progressPct }) => Math.round(progressPct * 10) / 10)).toEqual([10, 20, 31.3, 42.2]);
      expect(result?.trajectory.at(-1)?.zone).toBe('critical');
    });

    it('進捗確認サイクルの設定に合わせて点を打つ（日次は会社休日も除く）', async () => {
      const result = await monitor({
        settings: settingsOf({ progressReviewCycle: 'DAILY' }),
        entries: [{ ...confirm, entryDate: d('2026-11-02') }],
        holidays: [d('2026-11-05')],
      });

      // 11/3（文化の日）・11/5（会社休日）・土日を除く
      expect(result?.trajectory.map(({ date }) => date.slice(0, 10))).toEqual([
        '2026-11-02', '2026-11-04', '2026-11-06', '2026-11-09',
      ]);
    });

    it('すべて解放して分母がない時点は、消化率を null にする', async () => {
      const release = ledgerEntry('RELEASE', { id: 52, hours: 170, itemId: 1, entryDate: d('2026-10-27') });
      const records = snapshots.filter(({ taskId }) => taskId === 1);
      const result = await monitor({ entries: [confirm, release], tasks: [mainTask], records });

      expect(result?.trajectory.slice(1, 3)).toEqual([
        point('2026-10-26', 20, 5.9, 'healthy'),
        point('2026-11-02', 40, null, 'critical'),
      ]);
    });

    it('今日確定したばかりなら、今日の1点だけになる', async () => {
      const result = await monitor({ entries: [{ ...confirm, entryDate: d('2026-11-09') }], tasks: [mainTask] });

      expect(result?.trajectory).toEqual([point('2026-11-09', 54, 20.6, 'healthy')]);
    });
  });

  describe('消化の内訳', () => {
    it('超過は工程別、取り崩しは理由別とリスクの明細別に示す', async () => {
      expect((await monitor())?.breakdown).toEqual({
        overrun: {
          total: 35,
          phases: [
            { key: 'phase:10', name: '設計', value: 20 },
            { key: 'unlinked', name: '未紐付け・削除済み', value: 15 },
          ],
        },
        drawdown: { total: 80, risks: [{ itemId: 2, title: '外部API仕様の確定遅れ', value: 80 }], omission: 0 },
        releases: [],
      });
    });

    it('取り消した取り崩しは数えず、同じ明細の分は合計する。解放は履歴として示す', async () => {
      const task = (taskId: number) => ({ taskId, taskNo: `D1-${taskId}`, name: `タスク${taskId}` });
      const entries: BufferLedgerEntry[] = [
        confirm,
        drawdown(51, 40),
        drawdown(52, 10, { task: task(101) }),
        drawdown(53, 25, { cause: 'OMISSION', itemId: null, task: task(102) }),
        drawdown(54, 30, { task: task(103) }),
        ledgerEntry('DRAWDOWN_CANCEL', { id: 55, hours: 30, canceledEntryId: 54, entryDate: d('2026-11-01') }),
        ledgerEntry('RELEASE', { id: 56, hours: 15, amount: 90000, itemId: 1, entryDate: d('2026-11-05'), reason: '見積もりが固まった' }),
      ];

      const breakdown = (await monitor({ entries }))?.breakdown;

      expect(breakdown?.drawdown).toEqual({
        total: 75,
        risks: [{ itemId: 2, title: '外部API仕様の確定遅れ', value: 50 }],
        omission: 25,
      });
      expect(breakdown?.releases).toEqual([
        {
          id: 56,
          entryDate: '2026-11-05T00:00:00.000Z',
          itemTitle: '見積もりのブレ',
          destination: 'PROFIT_FORECAST',
          reason: '見積もりが固まった',
          value: 15,
        },
      ]);
    });

    it('全体で予算内に収まっていれば、工程ごとの差を残したまま、超過は 0 とする', async () => {
      const breakdown = (await monitor({
        actualHours: [['2026-10-30', 500]],
        actualHoursByTask: [[1, 480], [100, 20]],
      }))?.breakdown;

      expect(breakdown?.overrun).toEqual({
        total: 0,
        phases: [
          { key: 'phase:10', name: '設計', value: -60 },
          { key: 'phase:20', name: '製造', value: 20 },
        ],
      });
    });

    it('金額モードでは、台帳の金額と金額の AC − EV で示す', async () => {
      const release = ledgerEntry('RELEASE', { id: 52, hours: 15, amount: 90000, itemId: 1, entryDate: d('2026-11-05') });
      const breakdown = (await monitor({ entries: [...exampleEntries, release] }, { calculationMode: 'cost' }))?.breakdown;

      expect(breakdown).toMatchObject({
        overrun: { total: 175000, phases: [{ value: 100000 }, { value: 75000 }] },
        drawdown: { total: 400000, risks: [{ value: 400000 }], omission: 0 },
        releases: [{ value: 90000 }],
      });
    });
  });

  describe('スコープ追加の注記', () => {
    const added = (hours: number) => [addTaskItem({ taskNo: 'D1-0200', taskName: '帳票', baseline: baseline(hours) })];
    const removed = (hours: number) => [
      removeTaskItem({ taskId: 3, taskNo: 'D1-0003', name: '旧画面', baseline: baseline(hours), isStarted: false, isDrawnDown: false }),
    ];

    it('工数が増えたスコープ変更のうち、バッファを追加した記録がないものの工数を合計する', async () => {
      const buffered = RatioBufferItem.createForScopeChange(
        { id: 3, title: '帳票の見積もりのブレ', ratioPct: 10, ratioReason: '当初と同じ' },
        { id: 11, deltaHours: 200 }
      );
      const changes = [
        scopeChangeOf(11, d('2026-11-02'), added(200)), // バッファを追加済み
        scopeChangeOf(12, d('2026-11-03'), added(30.5)),
        scopeChangeOf(13, d('2026-11-04'), added(10)),
        scopeChangeOf(14, d('2026-11-04'), removed(50)), // 減らした分は対象にしない
        scopeChangeOf(9, d('2026-09-01'), added(99), 40), // 確定し直す前の記録
      ];

      expect((await monitor({ changes, planItems: [...items, buffered] }))?.unbufferedScopeHours).toBe(40.5);
    });

    it('スコープ変更がなければ 0h', async () => {
      expect((await monitor())?.unbufferedScopeHours).toBe(0);
    });
  });

  it('未確定のときと、フェーズを指定したときは、監視の情報を出さない', async () => {
    expect(await monitor({ entries: [] })).toBeNull();
    expect(await monitor(undefined, { phaseId: 10 })).toBeNull();
  });

  it('画面に渡すデータに、監視の情報を含める', async () => {
    const result = await createService().service.getEvmDashboardData(1);

    expect(serializeEvmDashboardData(result).bufferMonitoring).toEqual(result.bufferMonitoring);
  });

  describe('プロジェクト概要のバッファの状態（getBufferStatus）', () => {
    it('EVM ダッシュボードの工数モードと同じ値を返す', async () => {
      const { service } = createService({ settings: settingsOf({ bufferCriticalMarginPt: 10 }) });

      const status = await service.getBufferStatus(1);

      expect(status).toEqual((await service.getEvmDashboardData(1)).buffer);
      expect(status).toMatchObject({ status: 'CONFIRMED', remaining: 55, zone: 'critical' });
    });

    it('未確定なら、EVM の計算をせずに返す', async () => {
      const { service, evmRepository } = createService({ entries: [] });

      await expect(service.getBufferStatus(1)).resolves.toEqual({ status: 'UNCONFIRMED' });
      expect(evmRepository.getWbsEvmData).not.toHaveBeenCalled();
    });
  });

  function baseline(manHours: number) {
    return { startDate: d('2026-11-02'), endDate: d('2026-11-13'), manHours };
  }

  function scopeChangeOf(id: number, changedOn: Date, changeItems: PlanChangeItem[], confirmationEntryId = 50): PlanChange {
    return PlanChange.createFromDb({
      id,
      wbsId: 1,
      confirmationEntryId,
      changedOn,
      category: 'SCOPE_CHANGE',
      approval: { isPaid: false, approver: '部門長', approvedOn: changedOn },
      description: '帳票の追加',
      source: 'SCREEN',
      registeredBy: 'pm-1',
      items: changeItems,
    });
  }
});
