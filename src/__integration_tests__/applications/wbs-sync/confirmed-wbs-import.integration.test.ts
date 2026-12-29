import type { IBufferOperationApplicationService } from '@/applications/buffer/buffer-operation-application-service';
import type { IBufferPlanApplicationService } from '@/applications/buffer/buffer-plan-application-service';
import type { IEvmService } from '@/applications/evm/evm-service';
import type { IPlanChangeApplicationService } from '@/applications/plan-change/plan-change-application-service';
import type { WbsImportDecision } from '@/applications/wbs-sync/wbs-import-decision';
import { WbsSyncApplicationService } from '@/applications/wbs-sync/wbs-sync-application-service';
import type { ExcelWbs } from '@/domains/wbs-sync/excel-wbs';
import { container } from '@/lib/inversify.config';
import { SYMBOL } from '@/types/symbol';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * バッファ計画の確定後の差分インポート（docs/plans/excel-wbs-import-as-input-aid.md 3章）を、
 * Excel だけスタブにして、実リポジトリ＋実DBで通す。どの取り込みの後も、BAC の内訳で差をすべて説明できることを確かめる
 */
describe('確定後の差分インポート（統合・Excelスタブ）', () => {
  const USER_ID = 'confirmed-import-user';
  const operations = container.get<IBufferOperationApplicationService>(SYMBOL.IBufferOperationApplicationService);
  const bufferPlans = container.get<IBufferPlanApplicationService>(SYMBOL.IBufferPlanApplicationService);
  const planChanges = container.get<IPlanChangeApplicationService>(SYMBOL.IPlanChangeApplicationService);
  const evm = container.get<IEvmService>(SYMBOL.IEvmService);
  let service: WbsSyncApplicationService;
  let wbsId: number;
  let excelRows: ExcelWbs[] = [];

  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const row = (no: number, manHours: number, overrides: Partial<ExcelWbs> = {}): ExcelWbs => ({
    ROW_NO: no,
    PROJECT_ID: testIds.projectId,
    WBS_ID: `TEST-000${no}`,
    PHASE: 'テストフェーズ',
    ACTIVITY: '',
    TASK: `作業${no}`,
    TANTO: null,
    TANTO_REV: null,
    KIJUN_START_DATE: new Date(iso('2026-10-05')),
    KIJUN_END_DATE: new Date(iso('2026-10-30')),
    YOTEI_START_DATE: new Date(iso('2026-10-05')),
    YOTEI_END_DATE: new Date(iso('2026-10-30')),
    JISSEKI_START_DATE: null,
    JISSEKI_END_DATE: null,
    KIJUN_KOSU: manHours,
    YOTEI_KOSU: manHours,
    JISSEKI_KOSU: null,
    KIJUN_KOSU_BUFFER: null,
    STATUS: '未着手',
    BIKO: null,
    PROGRESS_RATE: 0,
    ...overrides,
  });
  const taskRow = (taskNo: string) =>
    global.prisma.wbsTask.findFirst({ where: { wbsId, taskNo }, include: { periods: { include: { kosus: true } } } });
  const hoursOf = (task: Awaited<ReturnType<typeof taskRow>>, type: 'KIJUN' | 'YOTEI') =>
    Number(task?.periods.find((period) => period.type === type)?.kosus[0]?.kosu);
  const loadBreakdown = async () => {
    const { bacBreakdown } = await evm.getEvmDashboardData(wbsId);
    return {
      current: bacBreakdown?.currentHours,
      drawn: bacBreakdown?.drawdown.hours,
      changed: bacBreakdown?.categories.map(({ deltaHours }) => deltaHours),
      unexplained: bacBreakdown?.unexplainedHours,
    };
  };
  const preview = async () => {
    const result = await service.previewImport(wbsId, 'diff');
    if (!result.success) throw new Error(result.error);
    if (!result.data.confirmedChanges) throw new Error('confirmedChanges がない');
    return result.data.confirmedChanges;
  };
  const approval = { isPaid: true, approver: '部門長', approvedOn: iso('2026-01-05') };
  const importWith = async (decision: Partial<WbsImportDecision>, confirmedDeletedTaskNos: string[] = []) =>
    service.syncDiff(wbsId, {
      decision: {
        planVersion: (await preview()).planVersion,
        additions: [],
        planChange: { category: 'SCOPE_CHANGE', approval, description: '帳票の見直し' },
        acceptsShortage: false,
        ...decision,
      },
      confirmedDeletedTaskNos,
      executedBy: USER_ID,
    });
  /** 取り込みで変わり得るものの全体。何も反映されていないことの確認に使う */
  const loadState = async () => ({
    tasks: await global.prisma.wbsTask.findMany({ where: { wbsId }, orderBy: { id: 'asc' }, include: { periods: { include: { kosus: true } } } }),
    plan: await global.prisma.bufferPlan.findUnique({ where: { wbsId }, include: { items: true, ledgerEntries: true } }),
    changes: await global.prisma.planChange.count({ where: { wbsId } }),
    snapshots: await global.prisma.taskProgressSnapshot.count({ where: { wbsId } }),
  });

  // 当初BAC 200h（作業1〜3）、確保量 110h（比率 20% ＋ リスク 70% × 100h）で確定し、20h を取り崩した WBS
  beforeAll(async () => {
    await seedTestProject(global.prisma);
    wbsId = testIds.wbsId;
    await global.prisma.users.create({
      data: { id: USER_ID, name: 't', displayName: 'T', email: 'confirmed-import@example.com' },
    });
    service = new WbsSyncApplicationService(
      container.get(SYMBOL.IWbsRepository),
      { findByWbsName: async () => excelRows, findDeletedSince: async () => [] },
      container.get(SYMBOL.ISyncLogRepository),
      container.get(SYMBOL.IPhaseRepository),
      container.get(SYMBOL.IWbsAssigneeRepository),
      container.get(SYMBOL.ITaskRepository),
      container.get(SYMBOL.ITaskDependencyRepository),
      container.get(SYMBOL.IBufferPlanRepository),
      container.get(SYMBOL.IConfirmedWbsImportService)
    );

    excelRows = [row(1, 100), row(2, 60), row(3, 40)];
    const initial = await service.syncDiff(wbsId);
    if (!initial.success) throw new Error(JSON.stringify(initial.errorDetails));
    await bufferPlans.addItem(wbsId, {
      type: 'RATIO', title: '見積もりのブレ', phaseId: null, ratioPct: 20, ratioReason: '過去の実績', releaseCondition: null,
    });
    await bufferPlans.addItem(wbsId, {
      type: 'RISK',
      title: '外部API仕様の確定遅れ',
      riskDescription: '原因 → 事象 → 影響',
      impactHours: 100,
      impactBreakdown: '作り直し 100h',
      probabilityLevel: 'HIGH',
      probabilityReason: '前回も遅れた',
      releaseCondition: '仕様の確定',
    });
    const confirmation = await bufferPlans.previewConfirmation(wbsId);
    if (!confirmation.success) throw new Error(confirmation.error);
    await bufferPlans.confirm(wbsId, USER_ID, confirmation.data.summary);
    const drawn = await operations.drawDown(wbsId, USER_ID, {
      planVersion: (await operations.getOperations(wbsId))!.planVersion,
      hours: 20,
      cause: { type: 'OMISSION' },
      reason: '漏れていた',
      task: { name: '取り崩しで作った作業', phaseId: testIds.phaseId, assigneeId: null, startDate: iso('2026-10-05'), endDate: iso('2026-10-09') },
      acceptsShortage: false,
    });
    if (!drawn.success) throw new Error(drawn.error);
    // 作業1は進行中、作業2には実績がある
    const [task1, task2] = [(await taskRow('TEST-0001'))!, (await taskRow('TEST-0002'))!];
    await global.prisma.wbsTask.update({ where: { id: task1.id }, data: { status: 'IN_PROGRESS', progressRate: 50 } });
    await global.prisma.workRecord.create({
      data: { userId: USER_ID, wbsId, taskId: task2.id, date: new Date(iso('2026-10-06')), hours_worked: 8 },
    });
  });
  afterAll(async () => {
    await global.prisma.workRecord.deleteMany({ where: { wbsId } });
    await global.prisma.planChange.deleteMany({ where: { wbsId } });
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId } });
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId } });
    await global.prisma.syncLog.deleteMany({ where: { projectId: testIds.projectId } });
    await global.prisma.wbsTask.deleteMany({ where: { wbsId } });
    await global.prisma.users.deleteMany({ where: { id: USER_ID } });
    await cleanupTestData(global.prisma);
  });

  it('洗い替えは、プレビューも実行も受け付けない', async () => {
    const before = await loadState();

    await expect(service.previewImport(wbsId, 'replace')).resolves.toMatchObject({ success: false });
    await expect(service.replaceAll(wbsId)).resolves.toMatchObject({ success: false });
    await expect(loadState()).resolves.toEqual(before);
  });

  it('プレビューで、取り込む内容・対象外になるもの・当初BACとの差を確認できる', async () => {
    excelRows = [
      // 予定を延ばし、基準・進捗も変えた。基準と進捗は取り込まない
      row(1, 100, { TASK: '作業1（改）', YOTEI_KOSU: 120, KIJUN_KOSU: 999, STATUS: '完了', PROGRESS_RATE: 100 }),
      row(3, 40),
      row(5, 30),
      row(6, 25.5),
      row(7, 10, { KIJUN_START_DATE: null, KIJUN_END_DATE: null, KIJUN_KOSU: null }),
    ];

    const changes = await preview();

    expect(changes).toMatchObject({
      initialBacHours: 200,
      currentBacHours: 220,
      plannedManHours: { before: 220, after: 240 },
      unchangedCount: 1,
      changed: [{ taskNo: 'TEST-0001', changedFields: ['name', 'plan'] }],
      ignoredChanges: [{ taskNo: 'TEST-0001', changedFields: ['status', 'progressRate', 'baseline'] }],
      unaddable: [{ taskNo: 'TEST-0007' }],
      deletable: [{ taskNo: 'TEST-0002', workRecordHours: 8, baselineManHours: 60 }],
      protectedTasks: [{ taskNo: 'TEST-0004', isMissing: true }],
      buffer: { unusedHours: 90 },
    });
    expect(changes.added.map(({ taskNo, baseline }) => [taskNo, baseline.manHours])).toEqual([['TEST-0005', 30], ['TEST-0006', 25.5]]);
  });

  it('ルールに反する取り込み（未使用の枠を超える取り崩し）では、変更も含めて何も反映しない', async () => {
    const before = await loadState();
    const rows = excelRows;
    excelRows = [...rows, row(8, 80)];

    const result = await importWith({
      additions: [
        { taskNo: 'TEST-0005', manHours: 30, handling: 'PLAN_CHANGE' },
        { taskNo: 'TEST-0006', manHours: 25.5, handling: 'DRAWDOWN', cause: { type: 'OMISSION' }, reason: '漏れていた' },
        { taskNo: 'TEST-0008', manHours: 80, handling: 'DRAWDOWN', cause: { type: 'OMISSION' }, reason: '漏れていた' },
      ],
      acceptsShortage: true,
    });

    excelRows = rows;
    expect(result).toMatchObject({ success: false, errorDetails: { message: expect.stringContaining('未使用の枠') } });
    await expect(loadState()).resolves.toEqual(before);
  });

  it('変更・追加・削除を1回で取り込み、BAC の差は計画変更と取り崩しの記録で説明できる', async () => {
    const task2 = (await taskRow('TEST-0002'))!;
    const { risks } = await preview();
    const costBefore = (await evm.getCurrentProgressHours(wbsId, new Date(iso('2026-12-31')))).actualHours;

    const result = await importWith(
      {
        additions: [
          { taskNo: 'TEST-0005', manHours: 30, handling: 'PLAN_CHANGE' },
          {
            taskNo: 'TEST-0006', manHours: 25.5, handling: 'DRAWDOWN',
            cause: { type: 'RISK_OCCURRENCE', itemId: risks[0].id }, reason: '作り直しが必要になった',
          },
        ],
      },
      ['TEST-0002']
    );

    expect(result).toMatchObject({
      success: true,
      summary: { addedCount: 2, changedCount: 1, unchangedCount: 1, deletedCount: 1 },
    });
    await expect(loadBreakdown()).resolves.toEqual({ current: 215.5, drawn: 45.5, changed: [-30, 0, 0], unexplained: 0 });

    // 既存のタスク：名前と予定だけが変わり、基準・状態・進捗は残る
    const task1 = await taskRow('TEST-0001');
    expect(task1).toMatchObject({ name: '作業1（改）', status: 'IN_PROGRESS' });
    expect([Number(task1?.progressRate), hoursOf(task1, 'KIJUN'), hoursOf(task1, 'YOTEI')]).toEqual([50, 100, 120]);
    // 削除：論理削除なので、作業実績との紐付けと AC は残る
    await expect(taskRow('TEST-0002')).resolves.toMatchObject({ id: task2.id, isDeleted: true });
    expect((await evm.getCurrentProgressHours(wbsId, new Date(iso('2026-12-31')))).actualHours).toBe(costBefore);
    // 追加：Excel の番号のまま、未着手で作る。基準のない行は追加しない
    const task6 = await taskRow('TEST-0006');
    expect(task6).toMatchObject({ status: 'NOT_STARTED' });
    expect(hoursOf(task6, 'KIJUN')).toBe(25.5);
    await expect(taskRow('TEST-0007')).resolves.toBeNull();

    const { items, history } = await bufferPlans.getBufferPlan(wbsId);
    expect(items.find((item) => item.type === 'RISK')).toMatchObject({ status: 'OCCURRED' });
    expect(history.at(-1)).toMatchObject({ type: 'DRAWDOWN', hours: 25.5, taskNo: 'TEST-0006' });
    const { changes } = await planChanges.getPlanChanges(wbsId);
    expect(changes).toMatchObject([{ source: 'IMPORT', category: 'SCOPE_CHANGE', deltaHours: -30 }]);
    // 進捗の履歴は、このインポートのログに紐付く
    const log = await global.prisma.syncLog.findFirstOrThrow({ where: { projectId: testIds.projectId }, orderBy: { id: 'desc' } });
    expect(log).toMatchObject({ syncStatus: 'SUCCESS', recordCount: 5, addedCount: 2, updatedCount: 1, deletedCount: 1 });
    const snapshots = await global.prisma.taskProgressSnapshot.findMany({ where: { syncLogId: log.id }, orderBy: { taskNo: 'asc' } });
    expect(snapshots.map(({ taskNo, isRemoved }) => [taskNo, isRemoved])).toEqual([
      ['TEST-0001', false], ['TEST-0002', true], ['TEST-0005', false], ['TEST-0006', false],
    ]);
    expect(snapshots[3].taskId).toBe(task6?.id);
  });

  it('取り崩しで追加したタスクは、次のインポートの対象外になる', async () => {
    excelRows = excelRows.filter(({ WBS_ID }) => WBS_ID !== 'TEST-0006');

    const { added, changed, deletable, protectedTasks } = await preview();

    expect([added, changed, deletable]).toEqual([[], [], []]);
    expect(protectedTasks.map(({ taskNo }) => taskNo)).toEqual(['TEST-0004', 'TEST-0006']);
    await expect(importWith({ planChange: null }, ['TEST-0006'])).resolves.toMatchObject({ success: false });
    await expect(taskRow('TEST-0006')).resolves.toMatchObject({ isDeleted: false });
  });

  it('削除したタスクがExcelに戻れば、同じタスクとして復活し、作業実績もつながる', async () => {
    const deleted = (await taskRow('TEST-0002'))!;
    excelRows = [...excelRows, row(2, 45)];
    expect((await preview()).added).toMatchObject([{ taskNo: 'TEST-0002', isRevived: true }]);

    await expect(
      importWith({ additions: [{ taskNo: 'TEST-0002', manHours: 45, handling: 'PLAN_CHANGE' }] })
    ).resolves.toMatchObject({ success: true });

    const revived = await taskRow('TEST-0002');
    expect(revived).toMatchObject({ id: deleted.id, isDeleted: false, deletedAt: null });
    expect(hoursOf(revived, 'KIJUN')).toBe(45);
    await expect(global.prisma.workRecord.count({ where: { taskId: deleted.id } })).resolves.toBe(1);
    await expect(loadBreakdown()).resolves.toEqual({ current: 260.5, drawn: 45.5, changed: [15, 0, 0], unexplained: 0 });
  });

  it('同じプレビューから同時に実行しても、1回だけ取り込む', async () => {
    excelRows = [...excelRows, row(9, 12)];
    const addition = { taskNo: 'TEST-0009', manHours: 12, handling: 'PLAN_CHANGE' as const };

    const results = await Promise.all([importWith({ additions: [addition] }), importWith({ additions: [addition] })]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    await expect(loadBreakdown()).resolves.toEqual({ current: 272.5, drawn: 45.5, changed: [27, 0, 0], unexplained: 0 });
  });
});
