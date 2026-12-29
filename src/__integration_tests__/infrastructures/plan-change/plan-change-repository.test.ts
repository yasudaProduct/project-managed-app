import type { PlanChangeTaskWrites } from '@/applications/plan-change/iplan-change-repository';
import { resolveBaselines } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem } from '@/domains/buffer/buffer-item';
import { PlanChange, type CreatePlanChangeInput } from '@/domains/plan-change/plan-change';
import { addTaskItem, changeBaselineItem, removeTaskItem, type PlannedTask } from '@/domains/plan-change/plan-change-item';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { buildProgressSnapshotInput } from '@/applications/task/progress-snapshot-input-builder';
import { BufferPlanRepository } from '@/infrastructures/buffer/buffer-plan-repository';
import { WbsEvmRepository } from '@/infrastructures/evm/wbs-evm-repository';
import { PlanChangeRepository } from '@/infrastructures/plan-change/plan-change-repository';
import { TaskRepository } from '@/infrastructures/task/task-repository';
import { WbsQueryRepository } from '@/infrastructures/wbs/wbs-query-repository';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * 計画変更の記録のリポジトリ（docs/specs/15-buffer.md 8章・15章）。
 * - 記録とタスクの変更を1つのトランザクションで反映すること
 * - 確定が取り消されたか、読み込んだ後に計画が変わっていたら、何も反映しないこと
 */
describe('PlanChangeRepository Integration Tests', () => {
  const repository = new PlanChangeRepository();
  const bufferPlanRepository = new BufferPlanRepository();
  const taskRepository = new TaskRepository();
  const USER_ID = 'plan-change-test-user';
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const baseline = (manHours: number, start = '2026-10-05', end = '2026-10-09') => ({
    startDate: d(start),
    endDate: d(end),
    manHours,
  });

  const newTask = (taskNo: string, manHours: number) =>
    Task.create({
      taskNo: TaskNo.reconstruct(taskNo),
      wbsId: testIds.wbsId,
      name: `タスク${taskNo}`,
      phaseId: testIds.phaseId,
      status: new TaskStatus({ status: 'NOT_STARTED' }),
      periods: (['YOTEI', 'KIJUN'] as const).map((type) =>
        Period.create({
          type: new PeriodType({ type }),
          startDate: d('2026-10-05'),
          endDate: d('2026-10-09'),
          manHours: [ManHour.create({ kosu: manHours, type: new ManHourType({ type: 'NORMAL' }) })],
        })
      ),
    });

  const loadTask = async (taskNo: string): Promise<Task> => {
    const task = (await taskRepository.findActiveByWbsId(testIds.wbsId)).find((t) => t.taskNo.getValue() === taskNo);
    if (!task) throw new Error(`タスクがありません（${taskNo}）`);
    return task;
  };
  const toPlanned = (task: Task): PlannedTask => ({
    taskId: task.id!,
    taskNo: task.taskNo.getValue(),
    name: task.name,
    baseline: baseline(task.getKijunKosus()!),
    isStarted: task.isStarted(),
    isDrawnDown: false,
  });
  const snapshotOf = (task: Task, isRemoved = false) => ({
    wbsId: testIds.wbsId,
    input: { ...buildProgressSnapshotInput({ task, costPerHour: 5000, actualStart: null, actualEnd: null }), isRemoved },
    snapshotAt: new Date(),
  });

  /** 計画の版と、有効な確定の記録のID */
  const loadPlanState = async () => {
    const plan = await bufferPlanRepository.findByWbsId(testIds.wbsId);
    const ledger = await bufferPlanRepository.findLedgerByWbsId(testIds.wbsId);
    return { version: plan!.version, confirmationEntryId: ledger.confirmationEntry!.id! };
  };
  const buildChange = (confirmationEntryId: number, overrides: Partial<CreatePlanChangeInput>) =>
    PlanChange.create({
      wbsId: testIds.wbsId,
      confirmationEntryId,
      changedOn: d('2026-10-20'),
      category: 'SCOPE_CHANGE',
      approval: { isPaid: false, approver: '部門長', approvedOn: d('2026-10-15') },
      description: '帳票の出力を追加する',
      source: 'SCREEN',
      registeredBy: USER_ID,
      items: [addTaskItem({ taskNo: 'T-9', taskName: 'タスクT-9', baseline: baseline(30) })],
      ...overrides,
    });
  const writes = (overrides: Partial<PlanChangeTaskWrites> = {}): PlanChangeTaskWrites => ({
    creates: [],
    updates: [],
    removes: [],
    ...overrides,
  });
  const loadBac = async () =>
    (await new WbsEvmRepository(new WbsQueryRepository()).getWbsEvmData(testIds.wbsId)).totalBaseManHours;

  beforeAll(async () => {
    await seedTestProject(global.prisma);
    await global.prisma.users.create({
      data: { id: USER_ID, name: 't', displayName: 'T', email: 'plan-change-test@example.com' },
    });
  });

  beforeEach(async () => {
    await taskRepository.create(newTask('T-1', 40));
    await taskRepository.create(newTask('T-2', 60));
    await bufferPlanRepository.addItem(
      testIds.wbsId,
      RatioBufferItem.create({ title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績' })
    );
    const plan = await bufferPlanRepository.findByWbsId(testIds.wbsId);
    const { baselineTasks, fills } = resolveBaselines(await bufferPlanRepository.findSourceTasks(testIds.wbsId));
    await bufferPlanRepository.confirm(
      plan!.confirm({
        tasks: baselineTasks,
        hourlyRate: 5000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: USER_ID,
      }),
      fills
    );
  });

  afterEach(async () => {
    const { wbsId } = testIds;
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId } });
    await global.prisma.workRecord.deleteMany({ where: { userId: USER_ID } });
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId } });
    await global.prisma.wbsTask.deleteMany({ where: { wbsId } });
  });

  afterAll(async () => {
    await global.prisma.users.deleteMany({ where: { id: USER_ID } });
    await cleanupTestData(global.prisma);
  });

  it('記録がなければ空', async () => {
    await expect(repository.findByWbsId(testIds.wbsId)).resolves.toEqual([]);
  });

  it('タスクの追加・削除・基準の変更と記録を、まとめて反映する', async () => {
    const [changed, removed] = [await loadTask('T-1'), await loadTask('T-2')];
    await global.prisma.workRecord.create({
      data: { userId: USER_ID, taskId: removed.id, wbsId: testIds.wbsId, date: d('2026-10-06'), hours_worked: 8 },
    });
    const { version, confirmationEntryId } = await loadPlanState();
    const after = baseline(50.5, '2026-10-12', '2026-10-16');
    const change = buildChange(confirmationEntryId, {
      items: [
        addTaskItem({ taskNo: 'T-9', taskName: 'タスクT-9', baseline: baseline(30) }),
        removeTaskItem(toPlanned(removed)),
        changeBaselineItem(toPlanned(changed), after),
      ],
    });
    changed.updateKijun({ startDate: after.startDate, endDate: after.endDate, kosu: after.manHours });

    await expect(
      repository.register(
        change,
        writes({
          creates: [newTask('T-9', 30)],
          updates: [{ task: changed, snapshot: snapshotOf(changed) }],
          removes: [{ taskId: removed.id!, tombstone: snapshotOf(removed, true) }],
        }),
        version
      )
    ).resolves.toEqual(expect.any(Number));

    // タスク：追加したタスクは予定と基準を持ち、基準の変更は予定に影響しない
    const added = await loadTask('T-9');
    expect([added.getYoteiKosus(), added.getKijunKosus()]).toEqual([30, 30]);
    const updated = await loadTask('T-1');
    expect([updated.getKijunStart(), updated.getKijunKosus(), updated.getYoteiKosus()]).toEqual([d('2026-10-12'), 50.5, 40]);
    await expect(global.prisma.wbsTask.count({ where: { id: removed.id } })).resolves.toBe(0);
    // 記録：追加したタスクのIDが入り、削除したタスクのIDとタスクNoも残る
    const [saved] = await repository.findByWbsId(testIds.wbsId);
    expect(saved).toEqual({
      ...change,
      id: expect.any(Number),
      items: [{ ...change.items[0], taskId: added.id }, change.items[1], change.items[2]],
    });
    // 増減が EVM の BAC と一致する（100h + 30h - 60h + 10.5h）
    expect(change.deltaHours).toBe(-19.5);
    await expect(loadBac()).resolves.toBe(80.5);
    // 削除しても実績は残り、進捗履歴には変更と削除が記録される
    await expect(global.prisma.workRecord.findFirst({ where: { userId: USER_ID } })).resolves.toMatchObject({ taskId: null });
    const snapshots = await global.prisma.taskProgressSnapshot.findMany({ where: { wbsId: testIds.wbsId }, orderBy: { taskNo: 'asc' } });
    expect(snapshots.map((s) => [s.taskNo, Number(s.baseManHours), s.isRemoved])).toEqual([
      ['T-1', 50.5, false],
      ['T-2', 60, true],
    ]);
    // 版が進むので、同時に進めていた確定の取り消しは反映されない
    expect((await loadPlanState()).version).toBe(version + 1);
  });

  it('記録した順に返し、スコープ変更以外は承認の情報を持たない', async () => {
    const first = await loadPlanState();
    await repository.register(buildChange(first.confirmationEntryId, {}), writes({ creates: [newTask('T-9', 30)] }), first.version);
    const removed = await loadTask('T-9');
    const second = await loadPlanState();
    await repository.register(
      buildChange(second.confirmationEntryId, {
        category: 'CORRECTION',
        description: '重複していた',
        items: [removeTaskItem(toPlanned(removed))],
      }),
      writes({ removes: [{ taskId: removed.id!, tombstone: snapshotOf(removed, true) }] }),
      second.version
    );

    const saved = await repository.findByWbsId(testIds.wbsId);

    expect(saved.map(({ category, approval, deltaHours }) => ({ category, approval, deltaHours }))).toEqual([
      { category: 'SCOPE_CHANGE', approval: { isPaid: false, approver: '部門長', approvedOn: d('2026-10-15') }, deltaHours: 30 },
      { category: 'CORRECTION', approval: null, deltaHours: -30 },
    ]);
  });

  describe('反映しない場合', () => {
    const expectNothingSaved = async () => {
      await expect(repository.findByWbsId(testIds.wbsId)).resolves.toEqual([]);
      const tasks = await taskRepository.findActiveByWbsId(testIds.wbsId);
      expect(tasks.map((task) => task.taskNo.getValue()).sort()).toEqual(['T-1', 'T-2']);
      await expect(loadBac()).resolves.toBe(100);
    };

    it('読み込んだ後に別の計画変更が記録されていたら、反映しない', async () => {
      const { version, confirmationEntryId } = await loadPlanState();

      await expect(
        repository.register(buildChange(confirmationEntryId, {}), writes({ creates: [newTask('T-9', 30)] }), version - 1)
      ).resolves.toBeNull();

      await expectNothingSaved();
      expect((await loadPlanState()).version).toBe(version);
    });

    it('確定が取り消されていたら、反映しない', async () => {
      const { version, confirmationEntryId } = await loadPlanState();
      const plan = await bufferPlanRepository.findByWbsId(testIds.wbsId);
      const ledger = await bufferPlanRepository.findLedgerByWbsId(testIds.wbsId);
      await bufferPlanRepository.cancelConfirmation(
        plan!.cancelConfirmation(ledger, { canceledOn: d('2026-10-02'), canceledBy: USER_ID, reason: '入力の誤り' })
      );

      for (const loaded of [version, version + 1]) {
        await expect(
          repository.register(buildChange(confirmationEntryId, {}), writes({ creates: [newTask('T-9', 30)] }), loaded)
        ).resolves.toBeNull();
      }

      await expectNothingSaved();
    });

    it('途中で失敗したら、それまでの変更もすべて取り消す', async () => {
      const { version, confirmationEntryId } = await loadPlanState();
      const change = buildChange(confirmationEntryId, {
        items: ['T-9', 'T-2'].map((taskNo) => addTaskItem({ taskNo, taskName: taskNo, baseline: baseline(30) })),
      });

      // P2002: T-2 はすでにあるため、タスクNo の一意制約に反する
      await expect(
        repository.register(change, writes({ creates: [newTask('T-9', 30), newTask('T-2', 30)] }), version)
      ).rejects.toMatchObject({ code: 'P2002' });

      await expectNothingSaved();
      expect((await loadPlanState()).version).toBe(version);
    });

    it('別のWBSのタスクは変えない', async () => {
      const other = await global.prisma.wbs.create({ data: { name: '別のWBS', projectId: testIds.projectId } });
      const otherTask = await global.prisma.wbsTask.create({
        data: { taskNo: 'T-1', name: '別のWBSのタスク', wbsId: other.id, status: 'NOT_STARTED' },
      });
      const target = { ...toPlanned(await loadTask('T-1')), taskId: otherTask.id };
      const { version, confirmationEntryId } = await loadPlanState();

      // P2025: 対象の行がない
      await expect(
        repository.register(
          buildChange(confirmationEntryId, { category: 'CORRECTION', items: [removeTaskItem(target)] }),
          writes({ removes: [{ taskId: otherTask.id, tombstone: snapshotOf(await loadTask('T-1'), true) }] }),
          version
        )
      ).rejects.toMatchObject({ code: 'P2025' });

      await expectNothingSaved();
      await expect(global.prisma.wbsTask.count({ where: { id: otherTask.id } })).resolves.toBe(1);
      await global.prisma.wbsTask.delete({ where: { id: otherTask.id } });
      await global.prisma.wbs.delete({ where: { id: other.id } });
    });
  });
});
