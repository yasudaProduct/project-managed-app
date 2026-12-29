import { resolveBaselines } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { BufferPlanRepository } from '@/infrastructures/buffer/buffer-plan-repository';
import { WbsEvmRepository } from '@/infrastructures/evm/wbs-evm-repository';
import { WbsQueryRepository } from '@/infrastructures/wbs/wbs-query-repository';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * バッファ計画リポジトリ（docs/specs/15-buffer.md 15章）。
 * - 明細（リスク／比率）の往復と、計画中だけ編集できること
 * - 確定・取り消しを1つのトランザクションで反映し、同時に変更された計画には反映しないこと
 * - 台帳が追記のみであること
 */
describe('BufferPlanRepository Integration Tests', () => {
  let repository: BufferPlanRepository;
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

  const risk = () =>
    RiskBufferItem.create({
      title: '外部API仕様の確定遅れ',
      riskDescription: '原因 → 事象 → 影響',
      impactHours: 80.5,
      impactBreakdown: '作り直し 60.5h、再テスト 20h',
      probabilityLevel: 'MEDIUM',
      probabilityPct: 40,
      probabilityReason: '前回も遅れた',
      releaseCondition: '仕様の確定',
    });
  const ratio = (phaseId: number | null = null) =>
    RatioBufferItem.create({ title: '見積もりのブレ', phaseId, ratioPct: 7.5, ratioReason: '過去の実績' });

  const tasks = [
    { taskId: 9001, taskNo: 'D1-0001', phaseId: 1, baseManHours: 100, costPerHour: 5000 },
    { taskId: 9002, taskNo: 'D1-0002', phaseId: null, baseManHours: 60.5, costPerHour: 7000 },
  ];
  const confirmInput = {
    tasks,
    hourlyRate: 6000,
    rateMethod: 'AVERAGE_RATE' as const,
    confirmedOn: d('2026-10-01'),
    confirmedBy: 'pm-1',
  };
  const cancelInput = { canceledOn: d('2026-10-02'), canceledBy: 'pm-2', reason: '入力の誤り' };

  const loadPlan = async () => {
    const plan = await repository.findByWbsId(testIds.wbsId);
    if (!plan) throw new Error('バッファ計画がありません');
    return plan;
  };

  beforeAll(async () => {
    repository = new BufferPlanRepository();
    await seedTestProject(global.prisma);
  });

  afterEach(async () => {
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId: testIds.wbsId } });
  });

  afterAll(async () => {
    await cleanupTestData(global.prisma);
  });

  describe('明細', () => {
    it('計画がまだなければ null', async () => {
      await expect(repository.findByWbsId(testIds.wbsId)).resolves.toBeNull();
    });

    it('最初の明細の登録で計画を作り、リスクと比率を登録した順に往復できる', async () => {
      await expect(repository.addItem(testIds.wbsId, risk())).resolves.toBe(true);
      await expect(repository.addItem(testIds.wbsId, ratio(testIds.phaseId))).resolves.toBe(true);

      const plan = await loadPlan();

      expect(plan.wbsId).toBe(testIds.wbsId);
      expect(plan.status).toBe('PLANNING');
      expect(plan.items).toHaveLength(2);
      expect(plan.items[0]).toMatchObject({ ...risk(), id: expect.any(Number) });
      expect(plan.items[1]).toMatchObject({ ...ratio(testIds.phaseId), id: expect.any(Number) });
    });

    it('明細を更新・削除できる', async () => {
      await repository.addItem(testIds.wbsId, risk());
      await repository.addItem(testIds.wbsId, ratio());
      const [first, second] = (await loadPlan()).items;

      const updated = RatioBufferItem.create({ id: second.id, title: '変更後', phaseId: null, ratioPct: 12, ratioReason: '見直し' });
      await expect(repository.updateItem(testIds.wbsId, updated)).resolves.toBe(true);
      await expect(repository.deleteItem(testIds.wbsId, first.id!)).resolves.toBe(true);

      expect((await loadPlan()).items).toEqual([updated]);
    });

    it('種別を変えて更新しても、前の種別の項目を残さない', async () => {
      await repository.addItem(testIds.wbsId, risk());
      const [item] = (await loadPlan()).items;

      await repository.updateItem(
        testIds.wbsId,
        RatioBufferItem.create({ id: item.id, title: '比率に変更', phaseId: null, ratioPct: 5, ratioReason: '理由' })
      );

      const row = await global.prisma.bufferItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(row).toMatchObject({ type: 'RATIO', riskDescription: null, impactHours: null, probabilityLevel: null, releaseCondition: null });
    });

    it('別のWBSの明細は、更新も削除もしない', async () => {
      await repository.addItem(testIds.wbsId, risk());
      const [item] = (await loadPlan()).items;
      const other = await global.prisma.wbs.create({ data: { name: '別のWBS', projectId: testIds.projectId } });
      await repository.addItem(other.id, ratio());

      await expect(repository.deleteItem(other.id, item.id!)).resolves.toBe(false);
      await expect(
        repository.updateItem(other.id, RatioBufferItem.create({ id: item.id, title: '書き換え', phaseId: null, ratioPct: 5, ratioReason: '理由' }))
      ).resolves.toBe(false);

      expect((await loadPlan()).items[0].title).toBe('外部API仕様の確定遅れ');
      await global.prisma.wbs.delete({ where: { id: other.id } });
    });

    it('比率の対象になっている工程は削除できない（対象がWBS全体に変わってしまうのを防ぐ）', async () => {
      await repository.addItem(testIds.wbsId, ratio(testIds.phaseId));

      // P2003: 外部キー違反（Prisma のエラーは rejects.toThrow() では例外と認識されない）
      await expect(global.prisma.wbsPhase.delete({ where: { id: testIds.phaseId } })).rejects.toMatchObject({
        code: 'P2003',
      });
    });
  });

  describe('確定時の基準の補完', () => {
    const period = (type: 'KIJUN' | 'YOTEI', start: string, end: string, kosu: number | null) => ({
      type,
      startDate: d(start),
      endDate: d(end),
      kosus: kosu === null ? undefined : { create: [{ wbsId: testIds.wbsId, kosu, type: 'NORMAL' as const }] },
    });
    const createTask = (taskNo: string, periods: ReturnType<typeof period>[], extra = {}) =>
      global.prisma.wbsTask.create({
        data: {
          taskNo,
          wbsId: testIds.wbsId,
          phaseId: testIds.phaseId,
          name: `タスク${taskNo}`,
          status: 'NOT_STARTED',
          periods: { create: periods },
          ...extra,
        },
      });

    afterEach(async () => {
      await global.prisma.wbsTask.deleteMany({ where: { wbsId: testIds.wbsId } });
      await global.prisma.wbsAssignee.deleteMany({ where: { wbsId: testIds.wbsId } });
      await global.prisma.users.deleteMany({ where: { id: 'buffer-test-user' } });
    });

    it('基準の有無（未設定と 0h）を区別し、担当者の単価と一緒に読み込む', async () => {
      await global.prisma.users.create({
        data: { id: 'buffer-test-user', name: 't', displayName: 'T', email: 'buffer-test@example.com' },
      });
      const assignee = await global.prisma.wbsAssignee.create({
        data: { wbsId: testIds.wbsId, assigneeId: 'buffer-test-user', costPerHour: 7000 },
      });
      const yotei = period('YOTEI', '2026-10-01', '2026-10-05', 10);
      await createTask('T-1', [yotei], { assigneeId: assignee.id });
      await createTask('T-2', [yotei, period('KIJUN', '2026-10-01', '2026-10-05', 0)]);
      await createTask('T-3', [yotei, period('KIJUN', '2026-10-02', '2026-10-06', null)]);
      await createTask('T-4', []);
      await createTask('T-5', [yotei], { isDeleted: true });

      const tasks = await repository.findSourceTasks(testIds.wbsId);

      const plan = { startDate: d('2026-10-01'), endDate: d('2026-10-05'), manHours: 10 };
      expect(tasks.map(({ taskNo, costPerHour, baseline, plan }) => ({ taskNo, costPerHour, baseline, plan }))).toEqual([
        { taskNo: 'T-1', costPerHour: 7000, baseline: null, plan },
        { taskNo: 'T-2', costPerHour: 5000, baseline: { ...plan, manHours: 0 }, plan },
        {
          taskNo: 'T-3',
          costPerHour: 5000,
          baseline: { startDate: d('2026-10-02'), endDate: d('2026-10-06'), manHours: null },
          plan,
        },
        { taskNo: 'T-4', costPerHour: 5000, baseline: null, plan: null },
      ]);
      expect(tasks[0]).toMatchObject({ name: 'タスクT-1', phaseId: testIds.phaseId });
    });

    it('確定と同時に基準を書き込み、当初BACが EVM の BAC と一致する', async () => {
      await createTask('T-1', [period('YOTEI', '2026-10-01', '2026-10-05', 10)]);
      await createTask('T-2', [
        period('YOTEI', '2026-10-01', '2026-10-05', 20),
        period('KIJUN', '2026-10-02', '2026-10-06', null),
      ]);
      await createTask('T-3', [
        period('YOTEI', '2026-10-01', '2026-10-05', 30),
        period('KIJUN', '2026-10-01', '2026-10-05', 25),
      ]);
      await repository.addItem(testIds.wbsId, ratio());
      const { baselineTasks, fills } = resolveBaselines(await repository.findSourceTasks(testIds.wbsId));
      expect(fills).toHaveLength(2);

      const confirmed = (await loadPlan()).confirm({ ...confirmInput, tasks: baselineTasks });
      await expect(repository.confirm(confirmed, fills)).resolves.toBe(true);

      const after = await repository.findSourceTasks(testIds.wbsId);
      expect(after.map((task) => task.baseline)).toEqual([
        { startDate: d('2026-10-01'), endDate: d('2026-10-05'), manHours: 10 },
        { startDate: d('2026-10-02'), endDate: d('2026-10-06'), manHours: 20 },
        { startDate: d('2026-10-01'), endDate: d('2026-10-05'), manHours: 25 },
      ]);
      expect(resolveBaselines(after).fills).toEqual([]);
      const evm = await new WbsEvmRepository(new WbsQueryRepository()).getWbsEvmData(testIds.wbsId);
      expect(evm.totalBaseManHours).toBe(55);
      expect((await loadPlan()).confirmation?.initialBacHours).toBe(55);
    });

    it('基準の期間が複数あるときは、読み込みと同じ最新の期間に工数を書き込む', async () => {
      const task = await createTask('T-1', [
        period('YOTEI', '2026-10-01', '2026-10-05', 10),
        period('KIJUN', '2026-09-01', '2026-09-05', 99),
      ]);
      await global.prisma.taskPeriod.create({
        data: { taskId: task.id, ...period('KIJUN', '2026-10-02', '2026-10-06', null) },
      });
      await repository.addItem(testIds.wbsId, ratio());
      const { baselineTasks, fills } = resolveBaselines(await repository.findSourceTasks(testIds.wbsId));
      const confirmed = (await loadPlan()).confirm({ ...confirmInput, tasks: baselineTasks });

      await expect(repository.confirm(confirmed, fills)).resolves.toBe(true);

      expect((await repository.findSourceTasks(testIds.wbsId))[0].baseline).toEqual({
        startDate: d('2026-10-02'),
        endDate: d('2026-10-06'),
        manHours: 10,
      });
    });

    it('確認した後に基準が入力されていたら、確定も基準の書き込みもしない', async () => {
      const task = await createTask('T-1', [period('YOTEI', '2026-10-01', '2026-10-05', 10)]);
      await repository.addItem(testIds.wbsId, ratio());
      const { baselineTasks, fills } = resolveBaselines(await repository.findSourceTasks(testIds.wbsId));
      const confirmed = (await loadPlan()).confirm({ ...confirmInput, tasks: baselineTasks });
      await global.prisma.taskPeriod.create({
        data: { taskId: task.id, ...period('KIJUN', '2026-10-01', '2026-10-05', 99) },
      });

      await expect(repository.confirm(confirmed, fills)).resolves.toBe(false);

      expect((await loadPlan()).status).toBe('PLANNING');
      expect((await repository.findSourceTasks(testIds.wbsId))[0].baseline?.manHours).toBe(99);
      await expect(global.prisma.taskPeriod.count({ where: { taskId: task.id, type: 'KIJUN' } })).resolves.toBe(1);
    });
  });

  describe('確定', () => {
    const addItemsAndConfirm = async () => {
      await repository.addItem(testIds.wbsId, risk());
      await repository.addItem(testIds.wbsId, ratio());
      const result = (await loadPlan()).confirm(confirmInput);
      await expect(repository.confirm(result, [])).resolves.toBe(true);
    };

    it('固定した値・台帳・確定時のタスク一覧をまとめて記録する', async () => {
      await addItemsAndConfirm();

      const plan = await loadPlan();
      expect(plan.status).toBe('CONFIRMED');
      expect(plan.confirmation).toEqual({
        initialBacHours: 160.5,
        initialBacAmount: 923500,
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
      });
      expect(plan.items.map((item) => item.securedHours)).toEqual([32.2, 12.04]);
      expect(plan.items[1]).toMatchObject({ targetHours: 160.5 });

      const ledger = await repository.findLedgerByWbsId(testIds.wbsId);
      expect(ledger.entries).toHaveLength(1);
      expect(ledger.entries[0]).toMatchObject({
        type: 'CONFIRM',
        entryDate: d('2026-10-01'),
        hours: 44.24,
        amount: 265440,
        decidedBy: 'pm-1',
      });

      const baseline = await global.prisma.bufferBaselineTask.findMany({
        where: { ledgerEntryId: ledger.entries[0].id },
        orderBy: { taskId: 'asc' },
      });
      expect(baseline.map((row) => ({ ...row, baseManHours: Number(row.baseManHours), costPerHour: Number(row.costPerHour) }))).toEqual(
        tasks.map((task) => expect.objectContaining(task))
      );
    });

    it('確定した後は、明細を追加・更新・削除しない', async () => {
      await addItemsAndConfirm();
      const [item] = (await loadPlan()).items;

      await expect(repository.addItem(testIds.wbsId, ratio())).resolves.toBe(false);
      await expect(repository.updateItem(testIds.wbsId, item)).resolves.toBe(false);
      await expect(repository.deleteItem(testIds.wbsId, item.id!)).resolves.toBe(false);

      expect((await loadPlan()).items).toHaveLength(2);
    });

    it('読み込んだ後に明細が変わっていたら、確定せず何も記録しない', async () => {
      await repository.addItem(testIds.wbsId, risk());
      const result = (await loadPlan()).confirm(confirmInput);
      await repository.addItem(testIds.wbsId, ratio()); // 別の人が明細を追加した

      await expect(repository.confirm(result, [])).resolves.toBe(false);

      expect((await loadPlan()).status).toBe('PLANNING');
      expect((await repository.findLedgerByWbsId(testIds.wbsId)).entries).toEqual([]);
    });

    it('同時に確定しても、記録されるのは1回だけ', async () => {
      await repository.addItem(testIds.wbsId, risk());
      const plan = await loadPlan();

      const results = await Promise.all([
        repository.confirm(plan.confirm(confirmInput), []),
        repository.confirm(plan.confirm(confirmInput), []),
      ]);

      expect(results.sort()).toEqual([false, true]);
      expect((await repository.findLedgerByWbsId(testIds.wbsId)).entries).toHaveLength(1);
    });

    it('取り消すと計画中に戻り、台帳と確定時のタスク一覧は残る', async () => {
      await addItemsAndConfirm();
      const ledger = await repository.findLedgerByWbsId(testIds.wbsId);
      const result = (await loadPlan()).cancelConfirmation(ledger, cancelInput);

      await expect(repository.cancelConfirmation(result)).resolves.toBe(true);

      const plan = await loadPlan();
      expect(plan.status).toBe('PLANNING');
      expect(plan.confirmation).toBeNull();
      expect(plan.items.map((item) => item.securedHours)).toEqual([null, null]);
      const after = await repository.findLedgerByWbsId(testIds.wbsId);
      expect(after.entries.map((entry) => entry.type)).toEqual(['CONFIRM', 'CONFIRM_CANCEL']);
      expect(after.entries[1]).toMatchObject({ reason: '入力の誤り', decidedBy: 'pm-2' });
      await expect(
        global.prisma.bufferBaselineTask.count({ where: { ledgerEntryId: after.entries[0].id } })
      ).resolves.toBe(2);
      await expect(repository.addItem(testIds.wbsId, ratio())).resolves.toBe(true);
    });

    it('同じ計画を二重に取り消さない', async () => {
      await addItemsAndConfirm();
      const ledger = await repository.findLedgerByWbsId(testIds.wbsId);
      const result = (await loadPlan()).cancelConfirmation(ledger, cancelInput);

      await repository.cancelConfirmation(result);
      await expect(repository.cancelConfirmation(result)).resolves.toBe(false);

      expect((await repository.findLedgerByWbsId(testIds.wbsId)).entries).toHaveLength(2);
    });
  });
});
