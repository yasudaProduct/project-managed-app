import type { IBufferOperationApplicationService } from '@/applications/buffer/buffer-operation-application-service';
import type { BufferDrawdownInput } from '@/applications/buffer/buffer-operation-dto';
import type { IBufferPlanApplicationService } from '@/applications/buffer/buffer-plan-application-service';
import type { IEvmService } from '@/applications/evm/evm-service';
import type { IPlanChangeApplicationService } from '@/applications/plan-change/plan-change-application-service';
import type { ITaskApplicationService } from '@/applications/task/task-application-service';
import { container } from '@/lib/inversify.config';
import { SYMBOL } from '@/types/symbol';
import { cleanupTestData, seedTestProject, testIds } from '../../helpers';

/**
 * 確定後のバッファの操作の一連の流れ（docs/specs/15-buffer.md 7章・8章・付録）を、実リポジトリ＋実DBで通す。
 * どの操作の後も、BAC の内訳で差をすべて説明できること（理由の記録がない差が 0h）を確かめる
 */
describe('バッファの操作の流れ（統合）', () => {
  const USER_ID = 'buffer-operation-flow-user';
  const operations = container.get<IBufferOperationApplicationService>(SYMBOL.IBufferOperationApplicationService);
  const bufferPlans = container.get<IBufferPlanApplicationService>(SYMBOL.IBufferPlanApplicationService);
  const planChanges = container.get<IPlanChangeApplicationService>(SYMBOL.IPlanChangeApplicationService);
  const tasks = container.get<ITaskApplicationService>(SYMBOL.ITaskApplicationService);
  const evm = container.get<IEvmService>(SYMBOL.IEvmService);
  let wbsId: number;

  const ok = { success: true };
  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const load = async () => (await operations.getOperations(wbsId))!;
  const itemIdOf = async (title: string) =>
    (await bufferPlans.getBufferPlan(wbsId)).items.find((item) => item.title === title)!.id;
  const taskOf = async (name: string) => (await tasks.getTaskAll(wbsId)).find((task) => task.name === name);
  const loadBreakdown = async () => {
    const { bacBreakdown } = await evm.getEvmDashboardData(wbsId);
    return {
      current: bacBreakdown?.currentHours,
      drawn: bacBreakdown?.drawdown.hours,
      changed: bacBreakdown?.categories.map(({ deltaHours }) => deltaHours),
      unexplained: bacBreakdown?.unexplainedHours,
    };
  };
  const drawDown = async (name: string, hours: number, cause: BufferDrawdownInput['cause']) =>
    operations.drawDown(wbsId, USER_ID, {
      planVersion: (await load()).planVersion,
      hours,
      cause,
      reason: `${name}が必要になった`,
      task: {
        name,
        phaseId: testIds.phaseId,
        assigneeId: null,
        startDate: iso('2026-11-02'),
        endDate: iso('2026-11-13'),
      },
      acceptsShortage: false,
    });
  const drawdownIdOf = async (taskName: string) =>
    (await bufferPlans.getBufferPlan(wbsId)).history.find(
      (entry) => entry.type === 'DRAWDOWN' && entry.taskName === taskName
    )!.id;

  // 当初BAC 1,000h、確保量 170h（比率 10% ＋ リスク 70% × 100h）で確定した WBS
  beforeAll(async () => {
    await seedTestProject(global.prisma);
    wbsId = testIds.wbsId;
    await global.prisma.users.create({
      data: { id: USER_ID, name: 't', displayName: 'T', email: 'buffer-operation-flow@example.com' },
    });
    await tasks.createTask({
      name: '実装',
      wbsId,
      phaseId: testIds.phaseId,
      yoteiStartDate: new Date(iso('2026-10-05')),
      yoteiEndDate: new Date(iso('2026-12-25')),
      yoteiKosu: 1000,
      status: 'NOT_STARTED',
    });
    await bufferPlans.addItem(wbsId, {
      type: 'RATIO', title: '見積もりのブレ', phaseId: null, ratioPct: 10, ratioReason: '過去の実績', releaseCondition: null,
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
    const preview = await bufferPlans.previewConfirmation(wbsId);
    if (!preview.success) throw new Error(preview.error);
    await bufferPlans.confirm(wbsId, USER_ID, preview.data.summary);
  });
  afterAll(async () => {
    await global.prisma.bufferPlan.deleteMany({ where: { wbsId } });
    await global.prisma.taskProgressSnapshot.deleteMany({ where: { wbsId } });
    await global.prisma.wbsTask.deleteMany({ where: { wbsId } });
    await global.prisma.users.deleteMany({ where: { id: USER_ID } });
    await cleanupTestData(global.prisma);
  });

  it('取り崩すと、タスクが作られて BAC が増え、内訳で説明できる', async () => {
    const itemId = await itemIdOf('外部API仕様の確定遅れ');
    await expect(drawDown('連携処理の作り直し', 80, { type: 'RISK_OCCURRENCE', itemId })).resolves.toMatchObject(ok);
    await expect(drawDown('データ移行', 30.5, { type: 'OMISSION' })).resolves.toMatchObject(ok);

    await expect(loadBreakdown()).resolves.toEqual({ current: 1110.5, drawn: 110.5, changed: [0, 0, 0], unexplained: 0 });
    expect(await taskOf('連携処理の作り直し')).toMatchObject({ kijunKosu: 80, yoteiKosu: 80, status: 'NOT_STARTED' });
    const { balance, items } = await load();
    expect(balance).toMatchObject({ securedHours: 170, drawnHours: 110.5, unusedHours: 59.5, remainingHours: 59.5 });
    expect(items.find((item) => item.itemId === itemId)?.requiredHours).toBe(0); // 発生したリスクは対象から外れる
    await expect(drawDown('枠を超える作業', 60, { type: 'OMISSION' })).resolves.toMatchObject({ success: false });
  });

  it('取り崩しは、消化の内訳に理由別・リスクの明細別に表れ、軌跡の最後の点は現在の値と一致する', async () => {
    const itemId = await itemIdOf('外部API仕様の確定遅れ');
    const { buffer, bufferMonitoring } = await evm.getEvmDashboardData(wbsId);

    expect(buffer).toMatchObject({ remaining: 59.5, forecastRemaining: 59.5 }); // 実績がないので、計画どおりに終わる見込み
    expect(bufferMonitoring?.breakdown).toEqual({
      overrun: { total: 0, phases: [] },
      drawdown: { total: 110.5, risks: [{ itemId, title: '外部API仕様の確定遅れ', value: 80 }], omission: 30.5 },
      releases: [],
    });
    expect(bufferMonitoring?.trajectory).toEqual([
      expect.objectContaining({ progressPct: 0, consumptionPct: expect.closeTo(65, 5), zone: 'critical' }), // 確定した今日の1点
    ]);
    await expect(evm.getBufferStatus(wbsId)).resolves.toEqual(buffer);
  });

  it('取り崩しで作ったタスクは、タスクの画面からも計画変更からも、削除と基準の変更ができない', async () => {
    const task = (await taskOf('データ移行'))!;
    const refused = { success: false, error: expect.stringContaining('先に取り崩しを取り消してください') };

    await expect(tasks.deleteTask(task.id)).resolves.toEqual(refused);
    await expect(tasks.updateTask({ wbsId, updateTask: { ...task, kijunKosu: 40 } })).resolves.toEqual(refused);
    await expect(
      planChanges.register(wbsId, USER_ID, {
        planVersion: (await load()).planVersion,
        category: 'CORRECTION',
        approval: null,
        description: '重複',
        items: [{ type: 'REMOVE', taskId: task.id }],
      })
    ).resolves.toEqual(refused);
    // 予定・状態・進捗は、通常の運用で変えられる
    await expect(
      tasks.updateTask({ wbsId, updateTask: { ...task, status: 'IN_PROGRESS', progressRate: 10 } })
    ).resolves.toMatchObject(ok);
  });

  it('取り崩しを取り消すと、タスクは削除されるか、スコープ変更として残り、どちらも内訳で説明できる', async () => {
    const cancel = async (taskName: string, task: Parameters<typeof operations.cancelDrawdown>[2]['task']) =>
      operations.cancelDrawdown(wbsId, USER_ID, {
        planVersion: (await load()).planVersion,
        drawdownEntryId: await drawdownIdOf(taskName),
        reason: '範囲外の作業と分かった',
        task,
      });

    await expect(cancel('連携処理の作り直し', { handling: 'DELETE' })).resolves.toMatchObject(ok);
    await expect(taskOf('連携処理の作り直し')).resolves.toBeUndefined();
    await expect(loadBreakdown()).resolves.toEqual({ current: 1030.5, drawn: 30.5, changed: [0, 0, 0], unexplained: 0 });

    const approval = { isPaid: true, approver: '部門長', approvedOn: iso('2026-01-05') };
    await expect(cancel('データ移行', { handling: 'RECLASSIFY', approval })).resolves.toMatchObject(ok);
    await expect(loadBreakdown()).resolves.toEqual({ current: 1030.5, drawn: 0, changed: [30.5, 0, 0], unexplained: 0 });
    expect((await load()).balance).toMatchObject({ drawnHours: 0, unusedHours: 170 });
    // 付け替えた後は、計画変更の対象にできる
    const { tasks: targets } = await planChanges.getPlanChanges(wbsId);
    expect(targets.find(({ name }) => name === 'データ移行')).toMatchObject({ isDrawnDown: false, isStarted: true });
  });

  it('スコープ変更を登録し、続けて、増えた範囲のバッファを追加できる', async () => {
    const registered = await planChanges.register(wbsId, USER_ID, {
      planVersion: (await load()).planVersion,
      category: 'SCOPE_CHANGE',
      approval: { isPaid: false, approver: '部門長', approvedOn: iso('2026-01-05') },
      description: '帳票の追加',
      items: [
        {
          type: 'ADD', name: '帳票', phaseId: testIds.phaseId, assigneeId: null,
          baseline: { startDate: iso('2026-11-02'), endDate: iso('2026-11-13'), manHours: 200 },
        },
      ],
    });
    if (!registered.success) throw new Error(registered.error);
    const scopeChangeId = registered.data.id;
    expect((await load()).scopeChanges[0]).toMatchObject({ id: scopeChangeId, deltaHours: 200, hasBuffer: false });
    const unbufferedHours = async () => (await evm.getEvmDashboardData(wbsId)).bufferMonitoring?.unbufferedScopeHours;
    await expect(unbufferedHours()).resolves.toBe(230.5); // 前のテストで付け替えた 30.5h を含む

    await expect(
      operations.addBuffer(wbsId, USER_ID, {
        planVersion: (await load()).planVersion,
        item: {
          type: 'SCOPE_CHANGE_RATIO', title: '帳票の見積もりのブレ', scopeChangeId, ratioPct: 10, ratioReason: '当初と同じ', releaseCondition: null,
        },
        reason: '帳票の追加に伴う決裁の変更',
        approver: '部門長',
        approvedOn: iso('2026-01-05'),
      })
    ).resolves.toMatchObject(ok);

    const { balance, scopeChanges, items } = await load();
    expect(balance.securedHours).toBe(190);
    expect(scopeChanges[0].hasBuffer).toBe(true);
    await expect(unbufferedHours()).resolves.toBe(30.5);
    // 帳票 200h の分は、追加した明細だけで数える。WBS全体の側は、残りの 1,030.5h の 10%（実績がないので出来高は 0h）
    const requiredOf = async (title: string) => {
      const itemId = await itemIdOf(title);
      return items.find((item) => item.itemId === itemId)?.requiredHours;
    };
    await expect(requiredOf('帳票の見積もりのブレ')).resolves.toBe(20);
    await expect(requiredOf('見積もりのブレ')).resolves.toBe(103.05);
    await expect(loadBreakdown()).resolves.toEqual({ current: 1230.5, drawn: 0, changed: [230.5, 0, 0], unexplained: 0 });
  });

  it('見直してクローズしたリスクの分を解放でき、操作があるので確定は取り消せない', async () => {
    const itemId = await itemIdOf('外部API仕様の確定遅れ');
    await expect(
      operations.reviewRisk(wbsId, {
        planVersion: (await load()).planVersion, itemId, status: 'CLOSED', probabilityLevel: 'HIGH',
      })
    ).resolves.toMatchObject(ok);
    await expect(
      operations.release(wbsId, USER_ID, {
        planVersion: (await load()).planVersion, itemId, hours: 70, reason: '仕様が確定した',
      })
    ).resolves.toMatchObject(ok);

    const { balance, items } = await load();
    expect(balance).toMatchObject({ securedHours: 190, releasedHours: 70, unusedHours: 120 });
    expect(items.find((item) => item.itemId === itemId)).toEqual({
      itemId,
      releasedHours: 70,
      requiredHours: 0,
      releasableHours: 0,
    });
    const { bufferMonitoring } = await evm.getEvmDashboardData(wbsId);
    expect(bufferMonitoring?.breakdown.releases).toMatchObject([
      { itemTitle: '外部API仕様の確定遅れ', reason: '仕様が確定した', value: 70 },
    ]);
    const { history, canCancelConfirmation } = await bufferPlans.getBufferPlan(wbsId);
    expect(history.map(({ type }) => type)).toEqual([
      'CONFIRM', 'DRAWDOWN', 'DRAWDOWN', 'DRAWDOWN_CANCEL', 'DRAWDOWN_CANCEL', 'ADDITION', 'RELEASE',
    ]);
    expect(canCancelConfirmation).toBe(false);
  });
});
