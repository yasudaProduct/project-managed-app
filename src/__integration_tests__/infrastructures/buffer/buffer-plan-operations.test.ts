import { buildProgressSnapshotInput } from '@/applications/task/progress-snapshot-input-builder';
import { resolveBaselines } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import type { AddBufferInput, DrawDownInput } from '@/domains/buffer/buffer-plan';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { addTaskItem, reclassifyTaskItem } from '@/domains/plan-change/plan-change-item';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { BufferPlanRepository } from '@/infrastructures/buffer/buffer-plan-repository';
import { WbsEvmRepository } from '@/infrastructures/evm/wbs-evm-repository';
import { PlanChangeRepository } from '@/infrastructures/plan-change/plan-change-repository';
import { TaskRepository } from '@/infrastructures/task/task-repository';
import { WbsQueryRepository } from '@/infrastructures/wbs/wbs-query-repository';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * 確定後のバッファの操作の保存（docs/specs/15-buffer.md 7章・15章）。
 * - 台帳の記録と、明細・タスク・計画変更の記録を1つのトランザクションで反映すること
 * - 読み込んだ後に計画が変わっていたら、何も反映しないこと
 */
describe('BufferPlanRepository の確定後の操作', () => {
  const repository = new BufferPlanRepository();
  const planChangeRepository = new PlanChangeRepository();
  const taskRepository = new TaskRepository();
  let wbsId: number;
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const baseline = (manHours: number) => ({ startDate: d('2026-11-02'), endDate: d('2026-11-13'), manHours });

  const newTask = (taskNo: string, manHours: number) =>
    Task.create({
      taskNo: TaskNo.reconstruct(taskNo),
      wbsId,
      name: `タスク${taskNo}`,
      phaseId: testIds.phaseId,
      status: new TaskStatus({ status: 'NOT_STARTED' }),
      periods: (['YOTEI', 'KIJUN'] as const).map((type) =>
        Period.create({
          type: new PeriodType({ type }),
          startDate: d('2026-11-02'),
          endDate: d('2026-11-13'),
          manHours: [ManHour.create({ kosu: manHours, type: new ManHourType({ type: 'NORMAL' }) })],
        })
      ),
    });

  const load = async () => {
    const plan = (await repository.findByWbsId(wbsId))!;
    return { plan, ledger: await repository.findLedgerByWbsId(wbsId) };
  };
  const riskOf = async () => (await load()).plan.items.find((item) => item.type === 'RISK') as RiskBufferItem;
  const loadBac = async () => (await new WbsEvmRepository(new WbsQueryRepository()).getWbsEvmData(wbsId)).totalBaseManHours;

  const addInput = (overrides: Partial<AddBufferInput> = {}): AddBufferInput => ({
    item: RatioBufferItem.create({ title: '見積もりの見直し', phaseId: null, ratioPct: 5, ratioReason: '精度が低い' }),
    tasks: [{ phaseId: null, baseManHours: 1000 }],
    reason: '決裁の変更',
    approver: '部門長',
    approvedOn: d('2026-10-15'),
    addedOn: d('2026-10-20'),
    addedBy: 'pm-1',
    ...overrides,
  });
  const drawInput = (overrides: Partial<DrawDownInput> = {}): DrawDownInput => ({
    hours: 80,
    cause: { type: 'OMISSION' },
    reason: 'データ移行の作業が漏れていた',
    task: { taskNo: 'T-9', name: 'タスクT-9', costPerHour: 7000 },
    overrunHours: 0,
    acceptsShortage: false,
    drawnOn: d('2026-11-01'),
    drawnBy: 'pm-1',
    ...overrides,
  });
  const drawDown = async (overrides: Partial<DrawDownInput> = {}) => {
    const { plan, ledger } = await load();
    await expect(repository.recordDrawdown(plan.drawDown(ledger, drawInput(overrides)), newTask('T-9', 80))).resolves.toBe(true);
    return (await load()).ledger.activeDrawdowns[0];
  };
  const cancelInput = (drawdownEntryId: number, taskHandling: 'DELETE' | 'RECLASSIFY') => ({
    drawdownEntryId,
    taskHandling,
    reason: '作業が不要になった',
    canceledOn: d('2026-11-10'),
    canceledBy: 'pm-1',
  });

  /** 取り崩しで作ったタスクを引き継ぐ、計画変更の記録 */
  const reclassifyingChange = (confirmationEntryId: number, taskId: number) =>
    PlanChange.create({
      wbsId,
      confirmationEntryId,
      changedOn: d('2026-11-10'),
      category: 'SCOPE_CHANGE',
      approval: { isPaid: true, approver: '部門長', approvedOn: d('2026-11-09') },
      description: '有償の追加作業として扱う',
      source: 'SCREEN',
      registeredBy: 'pm-1',
      items: [reclassifyTaskItem({ taskId, taskNo: 'T-9', name: 'タスクT-9', baseline: baseline(80), isStarted: false, isDrawnDown: true })],
    });
  /** タスクの削除を示すスナップショット */
  const tombstoneOf = async (taskId: number) => {
    const task = (await taskRepository.findActiveByWbsId(wbsId)).find((candidate) => candidate.id === taskId)!;
    const input = buildProgressSnapshotInput({ task, costPerHour: 5000, actualStart: null, actualEnd: null });
    return { wbsId, input: { ...input, isRemoved: true }, snapshotAt: new Date() };
  };

  beforeAll(async () => {
    await seedTestProject(global.prisma);
    wbsId = testIds.wbsId; // シードで決まる
  });

  // 確保量 170h（比率 100h ＋ リスク 70h）で確定した計画
  beforeEach(async () => {
    await taskRepository.create(newTask('T-1', 1000));
    await repository.addItem(
      wbsId,
      RatioBufferItem.create({ title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績' })
    );
    await repository.addItem(
      wbsId,
      RiskBufferItem.create({
        title: '外部API仕様の確定遅れ',
        riskDescription: '原因 → 事象 → 影響',
        impactHours: 100,
        impactBreakdown: '作り直し 80h、再テスト 20h',
        probabilityLevel: 'HIGH',
        probabilityPct: 70,
        probabilityReason: '前回も遅れた',
        releaseCondition: '仕様の確定',
      })
    );
    const { plan } = await load();
    const { baselineTasks } = resolveBaselines(await repository.findSourceTasks(wbsId));
    await repository.confirm(
      plan.confirm({
        tasks: baselineTasks,
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: 'pm-1',
      }),
      []
    );
  });

  afterEach(async () => {
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId } });
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId } });
    await global.prisma.wbsTask.deleteMany({ where: { wbsId } });
  });

  afterAll(async () => {
    await cleanupTestData(global.prisma);
  });

  describe('追加', () => {
    it('「追加」の明細を作り、台帳から参照する', async () => {
      const { plan } = await load();

      await expect(repository.recordAddition(plan.addBuffer(addInput()))).resolves.toBe(true);

      const after = await load();
      const added = after.plan.items[2];
      expect(added).toMatchObject({ origin: 'ADDITION', targetHours: 1000, securedHours: 50 });
      expect(after.ledger.entries[1]).toEqual({
        id: expect.any(Number),
        type: 'ADDITION',
        entryDate: d('2026-10-20'),
        hours: 50,
        amount: 300000,
        reason: '決裁の変更',
        decidedBy: 'pm-1',
        itemId: added.id,
        approver: '部門長',
        approvedOn: d('2026-10-15'),
      });
      expect(after.ledger.totals?.hours.secured).toBe(220);
      expect(after.plan.items.map((item) => item.origin)).toEqual(['INITIAL', 'INITIAL', 'ADDITION']);
    });

    it('スコープ変更で増えた範囲を対象にした明細を往復できる', async () => {
      const { plan, ledger } = await load();
      const change = PlanChange.create({
        wbsId,
        confirmationEntryId: ledger.confirmationEntry!.id!,
        changedOn: d('2026-10-20'),
        category: 'SCOPE_CHANGE',
        approval: { isPaid: false, approver: '部門長', approvedOn: d('2026-10-15') },
        description: '帳票を追加する',
        source: 'SCREEN',
        registeredBy: 'pm-1',
        items: [addTaskItem({ taskNo: 'T-2', taskName: 'タスクT-2', baseline: baseline(200) })],
      });
      await planChangeRepository.register(change, { creates: [newTask('T-2', 200)], updates: [], removes: [] }, plan.version);
      const [{ id, deltaHours }] = await planChangeRepository.findByWbsId(wbsId);
      const item = RatioBufferItem.createForScopeChange(
        { title: '追加機能のブレ', ratioPct: 10, ratioReason: '当初と同じ' },
        { id: id!, deltaHours }
      );

      await repository.recordAddition((await load()).plan.addBuffer(addInput({ item })));

      expect((await load()).plan.items[2]).toMatchObject({ scopeChangeId: id, phaseId: null, targetHours: 200, securedHours: 20 });
    });
  });

  describe('取り崩し', () => {
    it('タスクの作成と台帳の記録を同時に反映し、BAC が取り崩した分だけ増える', async () => {
      const drawdown = await drawDown();

      const task = await global.prisma.wbsTask.findFirstOrThrow({ where: { wbsId, taskNo: 'T-9' } });
      expect(drawdown).toEqual({
        id: expect.any(Number),
        type: 'DRAWDOWN',
        entryDate: d('2026-11-01'),
        hours: 80,
        amount: 560000,
        reason: 'データ移行の作業が漏れていた',
        decidedBy: 'pm-1',
        cause: 'OMISSION',
        itemId: null,
        task: { taskId: task.id, taskNo: 'T-9', name: 'タスクT-9' },
      });
      await expect(loadBac()).resolves.toBe(1080);
    });

    it('リスクの発生なら、対象のリスクも「発生」にする', async () => {
      const itemId = (await riskOf()).id!;

      const drawdown = await drawDown({ cause: { type: 'RISK_OCCURRENCE', itemId } });

      expect(drawdown).toMatchObject({ cause: 'RISK_OCCURRENCE', itemId });
      expect((await riskOf()).status).toBe('OCCURRED');
    });

    it('読み込んだ後に計画が変わっていたら、タスクも台帳も作らない', async () => {
      const { plan, ledger } = await load();
      const drawn = plan.drawDown(ledger, drawInput());
      await repository.recordAddition(plan.addBuffer(addInput())); // 別の人が追加した

      await expect(repository.recordDrawdown(drawn, newTask('T-9', 80))).resolves.toBe(false);

      await expect(global.prisma.wbsTask.count({ where: { wbsId, taskNo: 'T-9' } })).resolves.toBe(0);
      expect((await load()).ledger.activeDrawdowns).toEqual([]);
    });

    it('同時に取り崩しても、反映されるのは1件だけ（上限を超えて取り崩さない）', async () => {
      const { plan, ledger } = await load();
      const drawOf = (taskNo: string) =>
        repository.recordDrawdown(
          plan.drawDown(ledger, drawInput({ hours: 100, task: { taskNo, name: taskNo, costPerHour: 5000 } })),
          newTask(taskNo, 100)
        );

      const results = await Promise.all([drawOf('T-8'), drawOf('T-9')]);

      expect(results.sort()).toEqual([false, true]);
      expect((await load()).ledger.totals?.hours.drawn).toBe(100);
    });
  });

  describe('取り崩しの取り消し', () => {
    it('タスクを削除し、逆向きの記録と、削除を示すスナップショットを残す', async () => {
      const drawdown = await drawDown();
      const { plan, ledger } = await load();
      const canceled = plan.cancelDrawdown(ledger, cancelInput(drawdown.id!, 'DELETE'));
      const tombstone = await tombstoneOf(drawdown.task.taskId!);

      await expect(repository.recordDrawdownCancel(canceled, { type: 'DELETE', tombstone })).resolves.toBe(true);

      const after = await load();
      expect(after.ledger.entries[2]).toEqual({
        id: expect.any(Number),
        type: 'DRAWDOWN_CANCEL',
        entryDate: d('2026-11-10'),
        hours: 80,
        amount: 560000,
        reason: '作業が不要になった',
        decidedBy: 'pm-1',
        canceledEntryId: drawdown.id,
        taskHandling: 'DELETE',
      });
      expect(after.ledger.activeDrawdowns).toEqual([]);
      expect(after.ledger.totals?.hours.drawn).toBe(0);
      await expect(loadBac()).resolves.toBe(1000);
      await expect(
        global.prisma.taskProgressSnapshot.count({ where: { wbsId, taskId: drawdown.task.taskId!, isRemoved: true } })
      ).resolves.toBe(1);
    });

    it('計画変更の記録に付け替えると、タスクは残り、BAC の増分の理由が計画変更に移る', async () => {
      const drawdown = await drawDown();
      const { plan, ledger } = await load();
      const change = reclassifyingChange(ledger.confirmationEntry!.id!, drawdown.task.taskId!);
      const canceled = plan.cancelDrawdown(ledger, cancelInput(drawdown.id!, 'RECLASSIFY'));

      await expect(repository.recordDrawdownCancel(canceled, { type: 'RECLASSIFY', change })).resolves.toBe(true);

      expect((await load()).ledger.totals?.hours.drawn).toBe(0);
      await expect(loadBac()).resolves.toBe(1080);
      const [saved] = await planChangeRepository.findByWbsId(wbsId);
      expect(saved.items).toEqual([
        { type: 'ADD', taskId: drawdown.task.taskId, taskNo: 'T-9', taskName: 'タスクT-9', before: null, after: baseline(80), deltaHours: 80 },
      ]);
    });

    it('同じ取り崩しを二重に取り消さない', async () => {
      const drawdown = await drawDown();
      const { plan, ledger } = await load();
      const canceled = plan.cancelDrawdown(ledger, cancelInput(drawdown.id!, 'RECLASSIFY'));
      const change = reclassifyingChange(ledger.confirmationEntry!.id!, drawdown.task.taskId!);

      const results = await Promise.all([
        repository.recordDrawdownCancel(canceled, { type: 'RECLASSIFY', change }),
        repository.recordDrawdownCancel(canceled, { type: 'RECLASSIFY', change }),
      ]);

      expect(results.sort()).toEqual([false, true]);
      await expect(global.prisma.planChange.count({ where: { wbsId } })).resolves.toBe(1);
    });
  });

  describe('解放', () => {
    it('対象の明細と行き先を記録する。明細は変えない', async () => {
      const { plan, ledger } = await load();
      const itemId = (await riskOf()).id!;
      const released = plan.release(ledger, {
        itemId,
        hours: 70,
        reason: '仕様が確定した',
        releasedOn: d('2026-12-01'),
        releasedBy: 'pm-1',
      });

      await expect(repository.recordRelease(released)).resolves.toBe(true);
      await expect(repository.recordRelease(released)).resolves.toBe(false); // 二重に送信しても、版の照合で止まる

      const after = await load();
      expect(after.ledger.entries[1]).toMatchObject({ type: 'RELEASE', itemId, destination: 'PROFIT_FORECAST', hours: 70, amount: 420000 });
      expect(after.ledger.releasedHoursOf(itemId)).toBe(70);
      expect((await riskOf()).securedHours).toBe(70);
    });
  });

  describe('リスクの見直し', () => {
    it('状態と現在の発生確率だけを更新し、台帳には記録しない', async () => {
      const { plan } = await load();
      const itemId = (await riskOf()).id!;
      const reviewed = plan.reviewRisk(itemId, { status: 'OPEN', probabilityLevel: 'LOW', probabilityPct: 10 });

      await expect(repository.recordRiskReview(reviewed)).resolves.toBe(true);
      await expect(repository.recordRiskReview(reviewed)).resolves.toBe(false);

      expect(await riskOf()).toMatchObject({
        status: 'OPEN',
        currentProbabilityLevel: 'LOW',
        currentProbabilityPct: 10,
        probabilityLevel: 'HIGH',
        probabilityPct: 70,
        securedHours: 70,
      });
      expect((await load()).ledger.hasOperations).toBe(false);
    });

    it('見直しの後でも確定を取り消せ、取り消すと見直す前に戻る', async () => {
      const { plan } = await load();
      const itemId = (await riskOf()).id!;
      await repository.recordRiskReview(
        plan.reviewRisk(itemId, { status: 'CLOSED', probabilityLevel: 'LOW', probabilityPct: 10 })
      );
      const { plan: confirmed, ledger } = await load();

      await repository.cancelConfirmation(
        confirmed.cancelConfirmation(ledger, { canceledOn: d('2026-10-02'), canceledBy: 'pm-1', reason: '入力の誤り' })
      );

      expect(await riskOf()).toMatchObject({ status: 'OPEN', currentProbabilityLevel: 'HIGH', currentProbabilityPct: 70 });
    });
  });

  it('明細を参照する台帳の記録があっても、計画を消せば明細と台帳がまとめて消える', async () => {
    const drawdown = await drawDown({ cause: { type: 'RISK_OCCURRENCE', itemId: (await riskOf()).id! } });
    const { plan, ledger } = await load();
    await repository.recordDrawdownCancel(plan.cancelDrawdown(ledger, cancelInput(drawdown.id!, 'DELETE')), {
      type: 'DELETE',
      tombstone: await tombstoneOf(drawdown.task.taskId!),
    });

    await global.prisma.bufferPlan.delete({ where: { wbsId } });

    await expect(global.prisma.bufferItem.count({ where: { plan: { wbsId } } })).resolves.toBe(0);
    await expect(global.prisma.bufferLedgerEntry.count({ where: { plan: { wbsId } } })).resolves.toBe(0);
  });
});
