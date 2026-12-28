import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import 'reflect-metadata';
import { ConfirmedWbsImportService } from '@/applications/wbs-sync/confirmed-wbs-import-service';
import type { ConfirmedWbsImportWrites } from '@/applications/wbs-sync/iconfirmed-wbs-import-repository';
import type { WbsImportAddition, WbsImportDecision } from '@/applications/wbs-sync/wbs-import-decision';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { Phase } from '@/domains/phase/phase';
import { PhaseCode } from '@/domains/phase/phase-code';
import { TaskDependency } from '@/domains/task-dependency/task-dependency';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import { WorkRecord } from '@/domains/work-record/work-record';

/**
 * 確定後の差分インポート（docs/plans/excel-wbs-import-as-input-aid.md 3章）
 * 確保量 170h、取り崩し 80h、超過 35h → 未使用の枠 90h、バッファ残 55h
 */
describe('ConfirmedWbsImportService', () => {
  const wbsId = 3;
  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const d = (ymd: string) => new Date(iso(ymd));

  const plan = BufferPlan.createFromDb({
    id: 7,
    wbsId,
    items: [
      RatioBufferItem.create({
        id: 1, title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績', targetHours: 1000, securedHours: 100,
      }),
      RiskBufferItem.create({
        id: 2,
        title: '外部API仕様の確定遅れ',
        riskDescription: '原因 → 事象 → 影響',
        impactHours: 100,
        impactBreakdown: '作り直し 100h',
        probabilityReason: '前回も遅れた',
        releaseCondition: '仕様の確定',
        probabilityLevel: 'HIGH',
        probabilityPct: 70,
        securedHours: 70,
      }),
    ],
    confirmation: { initialBacHours: 500, initialBacAmount: 2500000, hourlyRate: 6000, rateMethod: 'AVERAGE_RATE' },
    version: 4,
  });
  const ledger = new BufferLedger([
    ledgerEntry('CONFIRM', { id: 50, hours: 170, amount: 1020000 }),
    ledgerEntry('DRAWDOWN', { id: 51, hours: 80, task: { taskId: 9, taskNo: 'D1-0009', name: '連携処理の作り直し' } }),
  ]);

  const period = (type: 'KIJUN' | 'YOTEI', kosu: number) =>
    Period.create({
      type: new PeriodType({ type }),
      startDate: d('2026-10-05'),
      endDate: d('2026-10-09'),
      manHours: [ManHour.create({ kosu, type: new ManHourType({ type: 'NORMAL' }) })],
    });
  type TaskArgs = { taskNo: string; name: string; base?: number; planned: number; assigneeId?: number };
  const taskProps = ({ taskNo, name, base, planned, assigneeId }: TaskArgs) => ({
    taskNo: TaskNo.reconstruct(taskNo),
    wbsId,
    name,
    phaseId: 10,
    assigneeId,
    status: new TaskStatus({ status: 'IN_PROGRESS' }),
    periods: [period('YOTEI', planned), ...(base === undefined ? [] : [period('KIJUN', base)])],
  });
  const excelTask = (args: TaskArgs) => Task.create({ ...taskProps(args), progressRate: 30 });

  const activeArgs = [
    { id: 1, taskNo: 'D1-0001', name: '画面設計', base: 400, planned: 400 },
    { id: 2, taskNo: 'D1-0002', name: '帳票', base: 60, planned: 65 },
    { id: 9, taskNo: 'D1-0009', name: '連携処理の作り直し', base: 80, planned: 95 },
  ];
  const buildActiveTasks = () =>
    activeArgs.map(({ id, ...args }) =>
      Task.createFromDb({
        id,
        ...taskProps(args),
        progressRate: 50,
        workRecords:
          id === 2
            ? [WorkRecord.createFromDb({ id: 1, userId: 'u5', taskId: 2, startDate: d('2026-10-05'), endDate: d('2026-10-05'), manHours: 8 })]
            : [],
      })
    );
  const schedule = (manHours: number) => ({ startDate: d('2026-10-05'), endDate: d('2026-10-09'), manHours });
  const sourceTasks: BufferSourceTask[] = activeArgs.map(({ id, taskNo, name, base, planned }) => ({
    taskId: id, taskNo, name, phaseId: 10, costPerHour: 5000, baseline: schedule(base), plan: schedule(planned),
  }));

  // Excel：画面設計の予定が 420h になり、帳票がなくなって、帳票A・データ移行が増えた。検証は基準がない
  const importedTasks = () => [
    excelTask({ taskNo: 'D1-0001', name: '画面設計', base: 400, planned: 420 }),
    excelTask({ taskNo: 'D1-0003', name: '帳票A', base: 60, planned: 60 }),
    excelTask({ taskNo: 'D1-0004', name: 'データ移行', base: 30.5, planned: 30, assigneeId: 5 }),
    excelTask({ taskNo: 'D1-0005', name: '検証', planned: 8 }),
  ];
  const target = () => ({
    wbsId,
    plan,
    source: {
      tasks: importedTasks(),
      phases: [Phase.createFromDb({ id: 10, name: '設計', code: new PhaseCode('D1'), seq: 1 })],
      assignees: [
        WbsAssignee.createFromDb({ id: 5, wbsId, userId: 'u5', userName: '担当 五郎', rate: 1, costPerHour: 7000, seq: 1 }),
      ],
    },
  });

  const bufferPlanRepository = { findLedgerByWbsId: jest.fn(), findSourceTasks: jest.fn() };
  const taskRepository = {
    findActiveByWbsId: jest.fn(),
    findSyncStateByWbsId: jest.fn(),
    findLatestSnapshotActuals: jest.fn(),
  };
  const taskDependencyRepository = { findByWbsId: jest.fn() };
  const evmService = { getCurrentProgressHours: jest.fn() };
  const importRepository = { apply: jest.fn() };
  let service: ConfirmedWbsImportService;

  beforeEach(() => {
    jest.resetAllMocks();
    // 日本時間では 10/20 の朝。UTC では前日
    jest.useFakeTimers({ now: new Date('2026-10-19T23:00:00.000Z') });
    bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(ledger);
    bufferPlanRepository.findSourceTasks.mockResolvedValue(sourceTasks);
    taskRepository.findActiveByWbsId.mockResolvedValue(buildActiveTasks());
    taskRepository.findSyncStateByWbsId.mockResolvedValue(
      activeArgs.map(({ id, taskNo }) => ({ id, taskNo, isDeleted: false }))
    );
    taskRepository.findLatestSnapshotActuals.mockResolvedValue({ actualStart: d('2026-10-05'), actualEnd: null });
    taskDependencyRepository.findByWbsId.mockResolvedValue([
      TaskDependency.create({ predecessorTaskId: 1, successorTaskId: 2, wbsId }),
    ]);
    evmService.getCurrentProgressHours.mockResolvedValue({ earnedHours: 100, actualHours: 135, tasks: [] });
    importRepository.apply.mockResolvedValue(true);
    service = new ConfirmedWbsImportService(
      bufferPlanRepository as never,
      taskRepository as never,
      taskDependencyRepository as never,
      evmService as never,
      importRepository as never
    );
  });
  afterEach(() => jest.useRealTimers());

  describe('プレビュー', () => {
    const preview = async () => {
      const result = await service.preview(target());
      if (!result.success) throw new Error(result.error);
      return result.data;
    };

    it('変更・追加・削除の候補と、対象外になるもの・取り込まない項目・追加できない行を返す', async () => {
      const common = { phaseName: '設計' };
      await expect(preview()).resolves.toMatchObject({
        unchangedCount: 0,
        changed: [{ ...common, taskNo: 'D1-0001', name: '画面設計', plannedManHours: 420, changedFields: ['plan'] }],
        added: [
          {
            ...common, taskNo: 'D1-0003', name: '帳票A', plannedManHours: 60, isRevived: false,
            baseline: { startDate: iso('2026-10-05'), endDate: iso('2026-10-09'), manHours: 60 },
          },
          { ...common, taskNo: 'D1-0004', name: 'データ移行', plannedManHours: 30, baseline: { manHours: 30.5 } },
        ],
        unaddable: [{ ...common, taskNo: 'D1-0005', name: '検証', plannedManHours: 8 }],
        deletable: [
          { ...common, taskNo: 'D1-0002', name: '帳票', baselineManHours: 60, workRecordHours: 8, hasDependencies: true },
        ],
        protectedTasks: [{ ...common, taskNo: 'D1-0009', changedFields: [], isMissing: true }],
        ignoredChanges: [{ taskNo: 'D1-0001', changedFields: ['progressRate'] }],
      });
    });

    it('当初BACとの差・予定工数・バッファの残りと、取り崩しで選ぶリスクを返す', async () => {
      await expect(preview()).resolves.toMatchObject({
        planVersion: 4,
        initialBacHours: 500,
        currentBacHours: 540, // 400 + 60 + 80
        plannedManHours: { before: 560, after: 580 }, // 追加・削除は画面で選ぶため、変更の分だけ
        buffer: { unusedHours: 90, remainingHours: 55 },
        risks: [{ id: 2, title: '外部API仕様の確定遅れ', status: 'OPEN' }],
      });
    });

    it('タスクNoの付け替えの疑い・形式から外れるタスクNo・削除済みからの復活を示す', async () => {
      const args = target();
      args.source.tasks = [
        excelTask({ taskNo: 'D1-0001', name: '画面設計', base: 400, planned: 400 }),
        excelTask({ taskNo: 'X-1', name: '帳票', base: 60, planned: 65 }),
      ];
      taskRepository.findSyncStateByWbsId.mockResolvedValue([{ id: 8, taskNo: 'X-1', isDeleted: true }]);

      await expect(service.preview(args)).resolves.toMatchObject({
        success: true,
        data: {
          renumberedTasks: [{ name: '帳票', phaseName: '設計', deletedTaskNo: 'D1-0002', addedTaskNo: 'X-1' }],
          irregularTaskNos: ['X-1'],
          added: [{ taskNo: 'X-1', isRevived: true }],
        },
      });
    });

    it('計画を読んだ直後に確定が取り消されていれば、エラーを返す', async () => {
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(new BufferLedger([]));

      await expect(service.preview(target())).resolves.toEqual({
        success: false,
        error: expect.stringContaining('計画が変わりました'),
      });
    });
  });

  describe('実行', () => {
    const asPlanChange = (taskNo: string, manHours: number): WbsImportAddition => ({ taskNo, manHours, handling: 'PLAN_CHANGE' });
    const asDrawdown = (taskNo: string, manHours: number, itemId?: number): WbsImportAddition => ({
      taskNo,
      manHours,
      handling: 'DRAWDOWN',
      cause: itemId === undefined ? { type: 'OMISSION' } : { type: 'RISK_OCCURRENCE', itemId },
      reason: `${taskNo}が必要になった`,
    });
    const asSkip = (taskNo: string, manHours: number): WbsImportAddition => ({ taskNo, manHours, handling: 'SKIP' });
    const replan = { category: 'REPLAN' as const, approval: null, description: '帳票を作り直す' };

    const execute = (
      decision: Partial<WbsImportDecision> = {},
      { deletedTaskNos = ['D1-0002'], executedBy = 'pm-1' as string | null, args = target() } = {}
    ) =>
      service.execute(args, {
        decision: {
          planVersion: 4,
          additions: [asPlanChange('D1-0003', 60), asDrawdown('D1-0004', 30.5)],
          planChange: replan,
          acceptsShortage: false,
          ...decision,
        },
        deletedTaskNos,
        executedBy: executedBy ?? undefined,
        projectId: 'PJ-1',
        recordCount: 4,
      });
    const applied = (): ConfirmedWbsImportWrites => importRepository.apply.mock.calls[0][1];
    const taskNosOf = (writes: ReadonlyArray<{ task: Task }>) => writes.map(({ task }) => task.taskNo.getValue());
    const expectRefused = async (result: ReturnType<typeof execute>, message: string) => {
      await expect(result).resolves.toEqual({ success: false, error: expect.stringContaining(message) });
      expect(importRepository.apply).not.toHaveBeenCalled();
    };

    it('変更・追加・削除を、計画変更の記録1件・取り崩し・インポートのログと一緒に反映し、件数を返す', async () => {
      await expect(execute()).resolves.toEqual({
        success: true,
        data: { addedCount: 2, changedCount: 1, unchangedCount: 0, deletedCount: 1 },
      });

      expect(importRepository.apply).toHaveBeenCalledTimes(1);
      expect(importRepository.apply.mock.calls[0][0]).toBe(plan); // 読み込んだときの版で照合する
      const { creates, updates, removes, planChange, drawdowns, syncLog } = applied();
      expect(taskNosOf(creates)).toEqual(['D1-0003', 'D1-0004']);
      expect(creates[0].task.getStatus()).toBe('NOT_STARTED');
      expect(updates.map(({ task }) => [task.id, task.getYoteiKosus(), task.getKijunKosus(), task.progressRate])).toEqual([
        [1, 420, 400, 50],
      ]);
      expect(removes.map(({ taskId }) => taskId)).toEqual([2]);
      expect(planChange).toMatchObject({
        wbsId, confirmationEntryId: 50, category: 'REPLAN', description: '帳票を作り直す', source: 'IMPORT', registeredBy: 'pm-1',
        changedOn: d('2026-10-20'),
      });
      expect(planChange?.items.map(({ type, taskNo, deltaHours }) => [type, taskNo, deltaHours])).toEqual([
        ['ADD', 'D1-0003', 60],
        ['REMOVE', 'D1-0002', -60],
      ]);
      expect(drawdowns.map(({ entry }) => entry)).toEqual([
        {
          type: 'DRAWDOWN', entryDate: d('2026-10-20'), hours: 30.5, amount: 213500, reason: 'D1-0004が必要になった', decidedBy: 'pm-1',
          cause: 'OMISSION', itemId: null, task: { taskId: null, taskNo: 'D1-0004', name: 'データ移行' },
        },
      ]);
      expect(syncLog).toEqual({
        projectId: 'PJ-1', syncStatus: 'SUCCESS', syncedAt: new Date(), recordCount: 4, addedCount: 2, updatedCount: 1, deletedCount: 1,
      });
    });

    it('進捗スナップショットには、変更後の値と、Excelからは取り込まない実績日（直近の値）を残す', async () => {
      await execute();

      const { creates, updates, removes } = applied();
      expect(updates[0].snapshot).toMatchObject({
        wbsId, snapshotAt: new Date(),
        input: { taskId: 1, plannedManHours: 420, baseManHours: 400, progressRate: 50, actualStart: d('2026-10-05'), isRemoved: false },
      });
      expect(creates[1].snapshot.input).toMatchObject({ taskId: null, taskNo: 'D1-0004', baseManHours: 30.5, costPerHour: 7000, actualStart: null });
      expect(removes[0].tombstone.input).toMatchObject({ taskId: 2, taskNo: 'D1-0002', isRemoved: true });
    });

    it('追加しないと決めたタスクは取り込まない。追加も削除もしなければ、記録は作らない', async () => {
      await expect(
        execute({ additions: [asSkip('D1-0003', 60), asSkip('D1-0004', 30.5)], planChange: null }, { deletedTaskNos: [] })
      ).resolves.toEqual({
        success: true,
        data: { addedCount: 0, changedCount: 1, unchangedCount: 0, deletedCount: 0 },
      });

      const { creates, removes, planChange, drawdowns } = applied();
      expect([creates, removes, planChange, drawdowns]).toEqual([[], [], null, []]);
    });

    it('論理削除済みの同じ番号のタスクは、そのタスクを復活させる', async () => {
      taskRepository.findSyncStateByWbsId.mockResolvedValue([{ id: 8, taskNo: 'D1-0003', isDeleted: true }]);

      await execute();

      expect(applied().creates.map(({ task }) => task.id)).toEqual([8, undefined]);
    });

    it('取り崩しの理由がリスクの発生なら、その明細を「発生」にする', async () => {
      await execute({ additions: [asPlanChange('D1-0003', 60), asDrawdown('D1-0004', 30.5, 2)] });

      expect(applied().drawdowns[0]).toMatchObject({
        occurredRisk: { id: 2, status: 'OCCURRED' },
        entry: { cause: 'RISK_OCCURRENCE', itemId: 2 },
      });
    });

    it('取り崩しの工数は 0.01h に丸め、作るタスクの基準工数も同じ値にする（BAC の内訳を合わせるため）', async () => {
      const args = target();
      args.source.tasks = [excelTask({ taskNo: 'D1-0004', name: 'データ移行', base: 12.346, planned: 12 })];

      await execute({ additions: [asDrawdown('D1-0004', 12.346)], planChange: null }, { deletedTaskNos: [], args });

      expect(applied().drawdowns[0].entry.hours).toBe(12.35);
      expect(applied().creates[0].task.getKijunKosus()).toBe(12.35);
      expect(applied().creates[0].snapshot.input.baseManHours).toBe(12.35);
    });

    describe('取り崩しの上限は、1回のインポートの合計で判定する', () => {
      const bothDrawn = [asDrawdown('D1-0003', 60), asDrawdown('D1-0004', 30.5)];
      const execWithin = (hours: number, acceptsShortage: boolean) => {
        const args = target();
        args.source.tasks = [
          excelTask({ taskNo: 'D1-0003', name: '帳票A', base: 30, planned: 30 }),
          excelTask({ taskNo: 'D1-0004', name: 'データ移行', base: hours, planned: 30 }),
        ];
        return execute(
          { additions: [asDrawdown('D1-0003', 30), asDrawdown('D1-0004', hours)], planChange: null, acceptsShortage },
          { deletedTaskNos: [], args }
        );
      };

      it('未使用の枠（90h）を超えれば、何も取り込まない', async () => {
        await expectRefused(
          execute({ additions: bothDrawn, planChange: null, acceptsShortage: true }, { deletedTaskNos: [] }),
          '未使用の枠'
        );
      });

      it('バッファ残（55h）を超えるときは、確認していなければ取り込まない', async () => {
        await expectRefused(execWithin(30, false), 'バッファ残');
        await expect(execWithin(30, true)).resolves.toMatchObject({ success: true });
      });

      it('バッファ残以内なら、確認なしで取り込める', async () => {
        await expect(execWithin(25, false)).resolves.toMatchObject({ success: true });
      });
    });

    it('計画変更のルール（組み替えは増減 0h、訂正は追加できない、説明は必須）に反すれば、何も取り込まない', async () => {
      await expectRefused(execute({}, { deletedTaskNos: [] }), '0hのときだけ');
      await expectRefused(execute({ planChange: { ...replan, category: 'CORRECTION' } }), 'タスクを追加できません');
      await expectRefused(execute({ planChange: { ...replan, description: ' ' } }), '説明を入力してください');
      await expectRefused(execute({ planChange: null }), '計画変更の理由');
    });

    it('プレビューの後に、計画・追加するタスク・削除するタスクが変わっていれば、何も取り込まない', async () => {
      const retry = 'もう一度プレビューを確認してから';
      await expectRefused(execute({ planVersion: 3 }), retry);
      // Excel に、確認していない追加が増えた・確認した追加がなくなった・基準工数が変わった
      await expectRefused(execute({ additions: [asPlanChange('D1-0003', 60)] }), 'D1-0004');
      await expectRefused(
        execute({ additions: [asPlanChange('D1-0003', 60), asSkip('D1-0004', 30.5), asSkip('D1-0006', 1)] }),
        'D1-0006'
      );
      await expectRefused(execute({ additions: [asPlanChange('D1-0003', 50), asSkip('D1-0004', 30.5)] }), 'D1-0003');
      // 選んだ削除の対象がなくなった（取り崩しで作ったタスクも選べない）
      await expectRefused(execute({}, { deletedTaskNos: ['D1-0002', 'D1-0009'] }), 'D1-0009');
    });

    it('読み込んだ後に計画が変わって反映できなければ、エラーを返す', async () => {
      importRepository.apply.mockResolvedValue(false);

      await expect(execute()).resolves.toEqual({ success: false, error: expect.stringContaining('計画が変わりました') });
    });

    it('実行者が分からなければ、記録を残せないため取り込まない', async () => {
      await expectRefused(execute({}, { executedBy: null }), '実行者');
    });
  });
});
