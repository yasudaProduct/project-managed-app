import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import 'reflect-metadata';
import type { PlanChangeTaskWrites } from '@/applications/plan-change/iplan-change-repository';
import { PlanChangeApplicationService } from '@/applications/plan-change/plan-change-application-service';
import type { PlanChangeInput } from '@/applications/plan-change/plan-change-dto';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { Phase } from '@/domains/phase/phase';
import { PhaseCode } from '@/domains/phase/phase-code';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { addTaskItem } from '@/domains/plan-change/plan-change-item';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { User } from '@/domains/user/user';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import { WorkRecord } from '@/domains/work-record/work-record';

/** 計画変更の記録のユースケース（docs/specs/15-buffer.md 8章） */
describe('PlanChangeApplicationService', () => {
  const wbsId = 3;
  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const d = (ymd: string) => new Date(iso(ymd));

  const planOf = (confirmed: boolean, version = 4) =>
    BufferPlan.createFromDb({
      id: 7,
      wbsId,
      items: [],
      confirmation: confirmed
        ? { initialBacHours: 100, initialBacAmount: 500000, hourlyRate: 5000, rateMethod: 'AVERAGE_RATE' }
        : null,
      version,
    });
  // 一度取り消して確定し直した計画。有効な確定は 22
  const ledger = new BufferLedger([
    ledgerEntry('CONFIRM', { id: 20 }),
    ledgerEntry('CONFIRM_CANCEL', { id: 21 }),
    ledgerEntry('CONFIRM', { id: 22 }),
  ]);

  // タスク1は、取り崩しで作った
  const drawnLedger = new BufferLedger([
    ...ledger.entries,
    ledgerEntry('DRAWDOWN', { id: 23, task: { taskId: 1, taskNo: 'D1-0001', name: '画面設計' } }),
  ]);

  const schedule = (manHours: number | null, start = '2026-10-05', end = '2026-10-09') => ({
    startDate: d(start),
    endDate: d(end),
    manHours,
  });
  const sourceTasks: BufferSourceTask[] = [
    { taskId: 1, taskNo: 'D1-0001', name: '画面設計', phaseId: 10, costPerHour: 7000, baseline: schedule(40), plan: schedule(45) },
    { taskId: 2, taskNo: 'D1-0002', name: '帳票設計', phaseId: 10, costPerHour: 5000, baseline: schedule(60), plan: schedule(60) },
  ];
  const period = (type: 'YOTEI' | 'KIJUN', manHours: number) =>
    Period.create({
      type: new PeriodType({ type }),
      startDate: d('2026-10-05'),
      endDate: d('2026-10-09'),
      manHours: [ManHour.create({ kosu: manHours, type: new ManHourType({ type: 'NORMAL' }) })],
    });
  const buildTasks = () => [
    Task.createFromDb({
      id: 1,
      taskNo: TaskNo.reconstruct('D1-0001'),
      wbsId,
      name: '画面設計',
      phaseId: 10,
      assigneeId: 5,
      status: new TaskStatus({ status: 'NOT_STARTED' }),
      periods: [period('YOTEI', 45), period('KIJUN', 40)],
      workRecords: [],
    }),
    // 状態は未着手のままだが、実績がある
    Task.createFromDb({
      id: 2,
      taskNo: TaskNo.reconstruct('D1-0002'),
      wbsId,
      name: '帳票設計',
      phaseId: 10,
      status: new TaskStatus({ status: 'NOT_STARTED' }),
      periods: [period('YOTEI', 60), period('KIJUN', 60)],
      workRecords: [
        WorkRecord.createFromDb({ id: 1, userId: 'u1', taskId: 2, startDate: d('2026-10-05'), endDate: d('2026-10-05'), manHours: 8 }),
      ],
    }),
  ];

  const baselineInput = (manHours: number, start = '2026-10-05', end = '2026-10-09') => ({
    startDate: iso(start),
    endDate: iso(end),
    manHours,
  });
  const input = (overrides: Partial<PlanChangeInput> = {}): PlanChangeInput => ({
    planVersion: 4,
    category: 'SCOPE_CHANGE',
    approval: { isPaid: false, approver: '部門長', approvedOn: iso('2026-10-15') },
    description: '帳票の出力を追加する',
    items: [{ type: 'ADD', name: '帳票の実装', phaseId: 20, assigneeId: 5, baseline: baselineInput(30) }],
    ...overrides,
  });

  const planChangeRepository = { findByWbsId: jest.fn(), register: jest.fn() };
  const bufferPlanRepository = { findByWbsId: jest.fn(), findLedgerByWbsId: jest.fn(), findSourceTasks: jest.fn() };
  const taskRepository = { findActiveByWbsId: jest.fn(), findLatestSnapshotActuals: jest.fn() };
  const taskFactory = { createTaskId: jest.fn(), createTaskIds: jest.fn() };
  const phaseRepository = { findByWbsId: jest.fn() };
  const wbsAssigneeRepository = { findByWbsId: jest.fn() };
  const userRepository = { findById: jest.fn() };
  let service: PlanChangeApplicationService;

  const registered = (): { change: PlanChange; writes: PlanChangeTaskWrites; version: number } => {
    const [change, writes, version] = planChangeRepository.register.mock.calls[0];
    return { change, writes, version };
  };

  beforeEach(() => {
    jest.resetAllMocks();
    // 日本時間では 10/20 の朝。UTC では前日
    jest.useFakeTimers({ now: new Date('2026-10-19T23:00:00.000Z') });
    planChangeRepository.findByWbsId.mockResolvedValue([]);
    planChangeRepository.register.mockResolvedValue(31);
    bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(true));
    bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(ledger);
    bufferPlanRepository.findSourceTasks.mockResolvedValue(sourceTasks);
    taskRepository.findActiveByWbsId.mockResolvedValue(buildTasks());
    taskRepository.findLatestSnapshotActuals.mockResolvedValue(null);
    taskFactory.createTaskIds.mockImplementation(async (_wbsId: number, phaseIds: number[]) =>
      phaseIds.map((phaseId, index) => TaskNo.reconstruct(`D${phaseId / 10}-000${index + 7}`))
    );
    phaseRepository.findByWbsId.mockResolvedValue([
      Phase.createFromDb({ id: 10, name: '設計', code: new PhaseCode('D1'), seq: 1 }),
      Phase.createFromDb({ id: 20, name: '実装', code: new PhaseCode('D2'), seq: 2 }),
    ]);
    wbsAssigneeRepository.findByWbsId.mockResolvedValue([
      WbsAssignee.createFromDb({ id: 5, wbsId, userId: 'u5', userName: '担当 五郎', rate: 1, costPerHour: 7000, seq: 1 }),
    ]);
    userRepository.findById.mockImplementation(async (id: string) =>
      id === 'pm-1' ? User.createFromDb({ id, name: 'pm', displayName: 'PM 太郎', email: 'pm@example.com', costPerHour: 5000 }) : null
    );
    service = new PlanChangeApplicationService(
      planChangeRepository,
      bufferPlanRepository as unknown as ConstructorParameters<typeof PlanChangeApplicationService>[1],
      taskRepository as unknown as ConstructorParameters<typeof PlanChangeApplicationService>[2],
      taskFactory,
      phaseRepository as unknown as ConstructorParameters<typeof PlanChangeApplicationService>[4],
      wbsAssigneeRepository as unknown as ConstructorParameters<typeof PlanChangeApplicationService>[5],
      userRepository as unknown as ConstructorParameters<typeof PlanChangeApplicationService>[6]
    );
  });
  afterEach(() => jest.useRealTimers());

  describe('計画変更としての登録が必要か（タスクの編集画面とガントの案内で使う）', () => {
    it.each([
      ['確定後は必要', planOf(true), true],
      ['計画中（取り消し後を含む）は不要', planOf(false), false],
      ['バッファ計画がなければ不要', null, false],
    ])('%s', async (_name, plan, expected) => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(plan);

      await expect(service.isPlanChangeRequired(wbsId)).resolves.toBe(expected);
    });
  });

  describe('画面に渡す内容', () => {
    const changeOf = (id: number, confirmationEntryId: number, registeredBy: string) =>
      PlanChange.createFromDb({
        id,
        wbsId,
        confirmationEntryId,
        changedOn: d('2026-10-10'),
        category: 'SCOPE_CHANGE',
        approval: { isPaid: true, approver: '部門長', approvedOn: d('2026-10-09') },
        description: `変更${id}`,
        source: 'SCREEN',
        registeredBy,
        items: [addTaskItem({ taskNo: 'D1-0009', taskName: '追加', baseline: { ...schedule(12), manHours: 12 } })],
      });

    it('今のタスクの基準と着手済みか、登録に使う選択肢を返す', async () => {
      const overview = await service.getPlanChanges(wbsId);

      expect(overview.planVersion).toBe(4);
      expect(overview.tasks).toEqual([
        { taskId: 1, taskNo: 'D1-0001', name: '画面設計', phaseName: '設計', baseline: baselineInput(40), isStarted: false, isDrawnDown: false },
        { taskId: 2, taskNo: 'D1-0002', name: '帳票設計', phaseName: '設計', baseline: baselineInput(60), isStarted: true, isDrawnDown: false },
      ]);
      expect(overview.phases).toEqual([{ id: 10, name: '設計' }, { id: 20, name: '実装' }]);
      expect(overview.assignees).toEqual([{ id: 5, name: '担当 五郎' }]);
    });

    it('取り崩しで作ったタスクを見分けられる（計画変更の対象にできないため）', async () => {
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(drawnLedger);

      const { tasks } = await service.getPlanChanges(wbsId);

      expect(tasks.map(({ taskId, isDrawnDown }) => [taskId, isDrawnDown])).toEqual([[1, true], [2, false]]);
    });

    it('未確定なら planVersion は null（記録は不要で、登録できない）', async () => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(false));
      expect((await service.getPlanChanges(wbsId)).planVersion).toBeNull();

      bufferPlanRepository.findByWbsId.mockResolvedValue(null);
      expect((await service.getPlanChanges(wbsId)).planVersion).toBeNull();
    });

    it('記録は新しい順に返し、確定し直す前の記録を見分けられる', async () => {
      planChangeRepository.findByWbsId.mockResolvedValue([changeOf(1, 20, 'pm-1'), changeOf(2, 22, 'gone')]);

      const { changes } = await service.getPlanChanges(wbsId);

      expect(changes.map(({ id, isEffective, registeredBy }) => ({ id, isEffective, registeredBy }))).toEqual([
        { id: 2, isEffective: true, registeredBy: 'gone' },
        { id: 1, isEffective: false, registeredBy: 'PM 太郎' },
      ]);
      expect(changes[1]).toMatchObject({
        changedOn: iso('2026-10-10'),
        category: 'SCOPE_CHANGE',
        approval: { isPaid: true, approver: '部門長', approvedOn: iso('2026-10-09') },
        description: '変更1',
        source: 'SCREEN',
        deltaHours: 12,
        items: [{ type: 'ADD', taskNo: 'D1-0009', taskName: '追加', before: null, after: baselineInput(12), deltaHours: 12 }],
      });
    });
  });

  describe('登録', () => {
    it('タスクの追加・削除・基準の変更を、1件の記録にまとめて保存する', async () => {
      const result = await service.register(
        wbsId,
        'pm-1',
        input({
          items: [
            { type: 'ADD', name: '帳票の実装', phaseId: 20, assigneeId: 5, baseline: baselineInput(30) },
            { type: 'REMOVE', taskId: 2 },
            { type: 'BASELINE_CHANGE', taskId: 1, baseline: baselineInput(50.5, '2026-10-12', '2026-10-16') },
          ],
        })
      );

      // 続けてバッファを追加できるように、記録のIDを返す
      expect(result).toEqual({ success: true, data: { id: 31 } });
      const { change, writes, version } = registered();
      expect(version).toBe(4);
      expect(change).toMatchObject({
        wbsId,
        confirmationEntryId: 22,
        changedOn: d('2026-10-20'),
        approval: { isPaid: false, approver: '部門長', approvedOn: d('2026-10-15') },
        source: 'SCREEN',
        registeredBy: 'pm-1',
      });
      expect(change.items.map(({ type, taskId, taskNo, deltaHours }) => [type, taskId, taskNo, deltaHours])).toEqual([
        ['ADD', null, 'D2-0007', 30],
        ['REMOVE', 2, 'D1-0002', -60],
        ['BASELINE_CHANGE', 1, 'D1-0001', 10.5],
      ]);

      // 追加するタスクの予定は、基準と同じ値にする
      const [created] = writes.creates;
      expect(created).toMatchObject({ name: '帳票の実装', wbsId, phaseId: 20, assigneeId: 5 });
      expect(created.taskNo.getValue()).toBe('D2-0007');
      expect(created.getStatus()).toBe('NOT_STARTED');
      expect([created.getYoteiStart(), created.getYoteiEnd(), created.getYoteiKosus()]).toEqual([d('2026-10-05'), d('2026-10-09'), 30]);
      expect([created.getKijunStart(), created.getKijunEnd(), created.getKijunKosus()]).toEqual([d('2026-10-05'), d('2026-10-09'), 30]);
      // 基準の変更は、変更後の値を進捗履歴にも残す。予定は変えない
      const [updated] = writes.updates;
      expect([updated.task.id, updated.task.getKijunKosus(), updated.task.getYoteiKosus()]).toEqual([1, 50.5, 45]);
      expect(updated.snapshot).toMatchObject({
        wbsId,
        input: { taskId: 1, baseManHours: 50.5, plannedManHours: 45, costPerHour: 7000, isRemoved: false },
      });
      // 削除は、進捗履歴に削除の印を残す
      expect(writes.removes).toEqual([
        { taskId: 2, tombstone: expect.objectContaining({ input: expect.objectContaining({ taskNo: 'D1-0002', isRemoved: true }) }) },
      ]);
    });

    it('変更前の基準は、EVM と同じ読み方の値を使う（タスクが古い基準を持っていても BAC の内訳とずれない）', async () => {
      bufferPlanRepository.findSourceTasks.mockResolvedValue([{ ...sourceTasks[0], baseline: schedule(38) }, sourceTasks[1]]);

      await service.register(wbsId, 'pm-1', input({ items: [{ type: 'REMOVE', taskId: 1 }] }));

      expect(registered().change.deltaHours).toBe(-38);
    });

    it('複数のタスクを追加するときは、続きのタスクNoをまとめて採番する', async () => {
      const add = (name: string, phaseId: number) =>
        ({ type: 'ADD', name, phaseId, assigneeId: null, baseline: baselineInput(20) }) as const;
      await service.register(
        wbsId,
        'pm-1',
        input({
          category: 'REPLAN',
          approval: null,
          items: [{ type: 'REMOVE', taskId: 1 }, add('画面設計A', 10), add('画面設計B', 10)],
        })
      );

      expect(taskFactory.createTaskIds).toHaveBeenCalledWith(wbsId, [10, 10]);
      expect(registered().writes.creates.map((task) => [task.name, task.taskNo.getValue(), task.assigneeId])).toEqual([
        ['画面設計A', 'D1-0007', undefined],
        ['画面設計B', 'D1-0008', undefined],
      ]);
    });

    it('スコープ変更以外では、承認の情報が渡されても記録しない', async () => {
      await service.register(wbsId, 'pm-1', input({ category: 'CORRECTION', items: [{ type: 'REMOVE', taskId: 2 }] }));

      expect(registered().change.approval).toBeNull();
    });

    describe('登録できない場合は、理由を返して何も保存しない', () => {
      const expectRefused = async (overrides: Partial<PlanChangeInput>, error: string) => {
        await expect(service.register(wbsId, 'pm-1', input(overrides))).resolves.toEqual({ success: false, error });
        expect(planChangeRepository.register).not.toHaveBeenCalled();
      };

      it('未確定（記録しなくても、タスクを直接変えられる）', async () => {
        for (const plan of [null, planOf(false)]) {
          bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
          await expectRefused({}, 'バッファ計画が確定していないため、計画変更は登録できません。タスクを直接変更してください');
        }
      });

      it('画面を開いた後に計画が変わっている', async () => {
        await expectRefused({ planVersion: 3 }, '画面を開いた後に計画が変わりました。画面を読み込み直してください');
      });

      it('対象のタスクがない', async () => {
        await expectRefused(
          { items: [{ type: 'REMOVE', taskId: 99 }] },
          '変更するタスクが見つかりません。画面を読み込み直してください'
        );
      });

      it('追加する工程・担当者が、このWBSのものではない', async () => {
        const add = { type: 'ADD', name: '追加', phaseId: 20, assigneeId: null, baseline: baselineInput(30) } as const;

        await expectRefused({ items: [{ ...add, phaseId: 99 }] }, '追加するタスクの工程が、このWBSにありません');
        await expectRefused({ items: [{ ...add, assigneeId: 99 }] }, '追加するタスクの担当者が、このWBSにいません');
      });

      it('取り崩しで作ったタスクを変えようとしている', async () => {
        bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(drawnLedger);

        for (const item of [
          { type: 'REMOVE', taskId: 1 } as const,
          { type: 'BASELINE_CHANGE', taskId: 1, baseline: baselineInput(80) } as const,
        ]) {
          await expectRefused(
            { items: [item] },
            'バッファの取り崩しで作ったタスクは、削除も基準の変更もできません。変えるときは、先に取り崩しを取り消してください（D1-0001）'
          );
        }
      });

      it('計画変更のルールに反している（着手済みのタスクの基準、合計が0hでない組み替え）', async () => {
        await expectRefused(
          { items: [{ type: 'BASELINE_CHANGE', taskId: 2, baseline: baselineInput(80) }] },
          '着手済みのタスクの基準は変えられません（D1-0002）'
        );
        await expectRefused(
          { category: 'REPLAN', approval: null },
          '計画の詳細化・組み替えは、工数の増減の合計が0hのときだけ登録できます（現在 +30h）'
        );
      });
    });

    it('保存するまでの間に計画が変わっていたら、読み込み直してもらう', async () => {
      planChangeRepository.register.mockResolvedValue(null);

      await expect(service.register(wbsId, 'pm-1', input())).resolves.toEqual({
        success: false,
        error: '画面を開いた後に計画が変わりました。画面を読み込み直してください',
      });
    });

    it('ルール違反ではない障害は、握りつぶさずに伝える', async () => {
      planChangeRepository.register.mockRejectedValue(new Error('接続エラー'));

      await expect(service.register(wbsId, 'pm-1', input())).rejects.toThrow('接続エラー');
    });
  });
});
