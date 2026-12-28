import type { IBufferPlanApplicationService } from '@/applications/buffer/buffer-plan-application-service';
import type { IEvmService } from '@/applications/evm/evm-service';
import type { IPlanChangeApplicationService } from '@/applications/plan-change/plan-change-application-service';
import type { PlanChangeInput } from '@/applications/plan-change/plan-change-dto';
import type { ITaskApplicationService } from '@/applications/task/task-application-service';
import { container } from '@/lib/inversify.config';
import { SYMBOL } from '@/types/symbol';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * 計画変更の一連の流れ（docs/specs/15-buffer.md 6章・8章）を、実リポジトリ＋実DBで通す。
 * 確定 → タスクの直接の変更は断られる → 計画変更として登録 → BAC の内訳が EVM の BAC と一致する
 */
describe('計画変更の流れ（統合）', () => {
  const USER_ID = 'plan-change-flow-user';
  const bufferPlans = container.get<IBufferPlanApplicationService>(SYMBOL.IBufferPlanApplicationService);
  const planChanges = container.get<IPlanChangeApplicationService>(SYMBOL.IPlanChangeApplicationService);
  const tasks = container.get<ITaskApplicationService>(SYMBOL.ITaskApplicationService);
  const evm = container.get<IEvmService>(SYMBOL.IEvmService);

  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const baseline = (manHours: number) => ({ startDate: iso('2026-10-05'), endDate: iso('2026-10-09'), manHours });
  const newTask = (name: string, manHours: number) => ({
    name,
    wbsId: testIds.wbsId,
    phaseId: testIds.phaseId,
    yoteiStartDate: new Date(iso('2026-10-05')),
    yoteiEndDate: new Date(iso('2026-10-09')),
    yoteiKosu: manHours,
    status: 'NOT_STARTED' as const,
  });
  const confirmPlan = async () => {
    const preview = await bufferPlans.previewConfirmation(testIds.wbsId);
    if (!preview.success) throw new Error(preview.error);
    await expect(bufferPlans.confirm(testIds.wbsId, USER_ID, preview.data.summary)).resolves.toMatchObject({ success: true });
  };
  const register = async (overrides: Partial<PlanChangeInput>) => {
    const { planVersion } = await planChanges.getPlanChanges(testIds.wbsId);
    return planChanges.register(testIds.wbsId, USER_ID, {
      planVersion: planVersion ?? -1,
      category: 'SCOPE_CHANGE',
      approval: { isPaid: false, approver: '部門長', approvedOn: iso('2026-01-05') },
      description: '帳票の出力を追加する',
      items: [],
      ...overrides,
    });
  };
  const taskIdOf = async (name: string) => (await tasks.getTaskAll(testIds.wbsId)).find((task) => task.name === name)!.id;
  const loadBreakdown = async () => {
    const { bacBreakdown, currentMetrics } = await evm.getEvmDashboardData(testIds.wbsId);
    return {
      bac: currentMetrics.bac,
      current: bacBreakdown?.currentHours,
      changed: bacBreakdown?.categories.map(({ deltaHours }) => deltaHours),
      unexplained: bacBreakdown?.unexplainedHours,
    };
  };

  beforeAll(async () => {
    await seedTestProject(global.prisma);
    await global.prisma.users.create({
      data: { id: USER_ID, name: 't', displayName: 'T', email: 'plan-change-flow@example.com' },
    });
  });
  afterAll(async () => {
    const { wbsId } = testIds;
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId } });
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId } });
    await global.prisma.wbsTask.deleteMany({ where: { wbsId } });
    await global.prisma.users.deleteMany({ where: { id: USER_ID } });
    await cleanupTestData(global.prisma);
  });

  it('確定後の変更は計画変更として登録し、BAC の内訳で差をすべて説明できる', async () => {
    const { wbsId } = testIds;
    await tasks.createTask(newTask('設計', 40));
    await tasks.createTask(newTask('実装', 60));
    await bufferPlans.addItem(wbsId, {
      type: 'RATIO', title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績', releaseCondition: null,
    });
    await confirmPlan();
    await expect(loadBreakdown()).resolves.toEqual({ bac: 100, current: 100, changed: [0, 0, 0], unexplained: 0 });

    // 直接の変更は断る
    const designId = await taskIdOf('設計');
    expect((await tasks.createTask(newTask('帳票', 30))).success).toBe(false);
    expect((await tasks.deleteTask(designId)).success).toBe(false);

    // スコープ変更：追加
    await expect(
      register({ items: [{ type: 'ADD', name: '帳票', phaseId: testIds.phaseId, assigneeId: null, baseline: baseline(30) }] })
    ).resolves.toMatchObject({ success: true });
    // 組み替え：設計 40h を 25h と 15h に分ける（同じ工程に2件。タスクNo は続きになる）
    const add = (name: string, manHours: number) =>
      ({ type: 'ADD', name, phaseId: testIds.phaseId, assigneeId: null, baseline: baseline(manHours) }) as const;
    await expect(
      register({
        category: 'REPLAN',
        approval: null,
        description: '設計を分割',
        items: [{ type: 'REMOVE', taskId: designId }, add('設計A', 25), add('設計B', 15)],
      })
    ).resolves.toMatchObject({ success: true });
    // 誤りの訂正：基準の変更
    await expect(
      register({
        category: 'CORRECTION',
        approval: null,
        description: '入力の誤り',
        items: [{ type: 'BASELINE_CHANGE', taskId: await taskIdOf('実装'), baseline: baseline(55.5) }],
      })
    ).resolves.toMatchObject({ success: true });

    await expect(loadBreakdown()).resolves.toEqual({ bac: 125.5, current: 125.5, changed: [30, 0, -4.5], unexplained: 0 });
    expect((await tasks.getTaskAll(wbsId)).map(({ taskNo, name }) => [taskNo, name]).sort()).toEqual([
      ['TEST-0002', '実装'],
      ['TEST-0003', '帳票'],
      ['TEST-0004', '設計A'],
      ['TEST-0005', '設計B'],
    ]);
  });

  it('着手済みのタスクの基準は変えられず、何も記録されない', async () => {
    const id = await taskIdOf('帳票');
    await global.prisma.wbsTask.update({ where: { id }, data: { progressRate: 10 } });

    await expect(
      register({ items: [{ type: 'BASELINE_CHANGE', taskId: id, baseline: baseline(80) }] })
    ).resolves.toEqual({ success: false, error: '着手済みのタスクの基準は変えられません（TEST-0003）' });

    expect((await planChanges.getPlanChanges(testIds.wbsId)).changes).toHaveLength(3);
  });

  it('計画変更があっても確定を取り消せて、確定し直すと内訳は新しい当初BACから始まる', async () => {
    await expect(bufferPlans.cancelConfirmation(testIds.wbsId, USER_ID, '明細の誤り')).resolves.toMatchObject({ success: true });
    await confirmPlan();

    await expect(loadBreakdown()).resolves.toEqual({ bac: 125.5, current: 125.5, changed: [0, 0, 0], unexplained: 0 });
    const { changes } = await planChanges.getPlanChanges(testIds.wbsId);
    expect(changes.map(({ isEffective }) => isEffective)).toEqual([false, false, false]);
  });
});
