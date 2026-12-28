import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import 'reflect-metadata';
import { BufferOperationApplicationService } from '@/applications/buffer/buffer-operation-application-service';
import type {
  BufferAdditionInput,
  BufferDrawdownCancelInput,
  BufferDrawdownInput,
} from '@/applications/buffer/buffer-operation-dto';
import type { DrawdownCancelTaskWrite } from '@/applications/buffer/ibuffer-plan-repository';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import { BufferPlan, type CanceledDrawdown, type DrawnBuffer } from '@/domains/buffer/buffer-plan';
import { Phase } from '@/domains/phase/phase';
import { PhaseCode } from '@/domains/phase/phase-code';
import { PlanChange } from '@/domains/plan-change/plan-change';
import { addTaskItem } from '@/domains/plan-change/plan-change-item';
import { SystemSettings } from '@/domains/system-settings/system-settings';
import { ManHour } from '@/domains/task/man-hour';
import { Period } from '@/domains/task/period';
import { Task } from '@/domains/task/task';
import { ManHourType } from '@/domains/task/value-object/man-hour-type';
import { PeriodType } from '@/domains/task/value-object/period-type';
import { TaskNo } from '@/domains/task/value-object/task-id';
import { TaskStatus } from '@/domains/task/value-object/task-status';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';
import type { PlanChangeCategory } from '@/types/plan-change';

/**
 * 確定後のバッファの操作のユースケース（docs/specs/15-buffer.md 7章。数値は付録の計算例）
 * 確保量 170h、取り崩し 80h、超過 35h → 未使用の枠 90h、バッファ残 55h
 */
describe('BufferOperationApplicationService', () => {
  const wbsId = 3;
  const iso = (ymd: string) => `${ymd}T00:00:00.000Z`;
  const d = (ymd: string) => new Date(iso(ymd));
  const ok = { success: true, data: undefined };
  const changedPlan = { success: false, error: '画面を開いた後に計画が変わりました。画面を読み込み直してください' };

  const ratioItem = RatioBufferItem.create({
    id: 1,
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '過去の実績',
    targetHours: 1000,
    securedHours: 100,
  });
  const riskArgs = {
    title: '外部API仕様の確定遅れ',
    riskDescription: '原因 → 事象 → 影響',
    impactHours: 100,
    impactBreakdown: '作り直し 100h',
    probabilityReason: '前回も遅れた',
    releaseCondition: '仕様の確定',
  };
  const riskItem = RiskBufferItem.create({
    ...riskArgs,
    id: 2,
    probabilityLevel: 'HIGH',
    probabilityPct: 70,
    securedHours: 70,
  });
  const planOf = (confirmed = true, items: BufferItem[] = [ratioItem, riskItem]) =>
    BufferPlan.createFromDb({
      id: 7,
      wbsId,
      items,
      confirmation: confirmed
        ? { initialBacHours: 1000, initialBacAmount: 5000000, hourlyRate: 6000, rateMethod: 'AVERAGE_RATE' }
        : null,
      version: 4,
    });

  const drawnTask = { taskId: 9, taskNo: 'D2-0009', name: '連携処理の作り直し' };
  const confirmEntry = ledgerEntry('CONFIRM', { id: 50, hours: 170, amount: 1020000 });
  const drawdownEntry = ledgerEntry('DRAWDOWN', { id: 51, hours: 80, amount: 560000, task: drawnTask });
  const ledgerOf = (...entries: BufferLedgerEntry[]) => new BufferLedger([confirmEntry, ...entries]);

  const schedule = (manHours: number) => ({ startDate: d('2026-10-05'), endDate: d('2026-10-09'), manHours });
  const sourceTasks: BufferSourceTask[] = [
    { taskId: 1, taskNo: 'D1-0001', name: '設計', phaseId: 10, costPerHour: 5000, baseline: schedule(1000), plan: schedule(1000) },
    { ...drawnTask, phaseId: 20, costPerHour: 7000, baseline: schedule(80), plan: schedule(95) },
  ];
  const taskOf = ({ taskId, taskNo, name, phaseId }: BufferSourceTask) =>
    Task.createFromDb({
      id: taskId,
      taskNo: TaskNo.reconstruct(taskNo),
      wbsId,
      name,
      phaseId: phaseId ?? undefined,
      status: new TaskStatus({ status: 'IN_PROGRESS' }),
      periods: [
        Period.create({
          type: new PeriodType({ type: 'KIJUN' }),
          startDate: d('2026-10-05'),
          endDate: d('2026-10-09'),
          manHours: [ManHour.create({ kosu: 80, type: new ManHourType({ type: 'NORMAL' }) })],
        }),
      ],
    });

  const changeOf = (
    id: number,
    taskId: number,
    hours: number,
    overrides: { category?: PlanChangeCategory; confirmationEntryId?: number } = {}
  ) =>
    PlanChange.createFromDb({
      id,
      wbsId,
      confirmationEntryId: 50,
      changedOn: d('2026-10-15'),
      category: 'SCOPE_CHANGE',
      approval: { isPaid: false, approver: '部門長', approvedOn: d('2026-10-14') },
      description: `変更${id}`,
      source: 'SCREEN',
      registeredBy: 'pm-1',
      items: [
        {
          ...addTaskItem({ taskNo: `D1-00${taskId}`, taskName: '追加', baseline: schedule(Math.abs(hours)) }),
          taskId,
          deltaHours: hours,
        },
      ],
      ...overrides,
    });

  const bufferPlanRepository = {
    findByWbsId: jest.fn(),
    findLedgerByWbsId: jest.fn(),
    findSourceTasks: jest.fn(),
    recordAddition: jest.fn(),
    recordDrawdown: jest.fn(),
    recordDrawdownCancel: jest.fn(),
    recordRelease: jest.fn(),
    recordRiskReview: jest.fn(),
  };
  const planChangeRepository = { findByWbsId: jest.fn(), register: jest.fn() };
  const taskRepository = { findActiveByWbsId: jest.fn() };
  const taskFactory = { createTaskId: jest.fn(), createTaskIds: jest.fn() };
  const phaseRepository = { findByWbsId: jest.fn() };
  const wbsAssigneeRepository = { findByWbsId: jest.fn() };
  const systemSettingsRepository = { get: jest.fn() };
  const evmService = { getCurrentProgressHours: jest.fn() };
  const writes = [
    bufferPlanRepository.recordAddition,
    bufferPlanRepository.recordDrawdown,
    bufferPlanRepository.recordDrawdownCancel,
    bufferPlanRepository.recordRelease,
    bufferPlanRepository.recordRiskReview,
  ];
  const expectNothingSaved = () => writes.forEach((write) => expect(write).not.toHaveBeenCalled());
  let service: BufferOperationApplicationService;

  beforeEach(() => {
    jest.resetAllMocks();
    // 日本時間では 10/20 の朝。UTC では前日
    jest.useFakeTimers({ now: new Date('2026-10-19T23:00:00.000Z') });
    bufferPlanRepository.findByWbsId.mockResolvedValue(planOf());
    bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(ledgerOf(drawdownEntry));
    bufferPlanRepository.findSourceTasks.mockResolvedValue(sourceTasks);
    writes.forEach((write) => write.mockResolvedValue(true));
    planChangeRepository.findByWbsId.mockResolvedValue([]);
    taskRepository.findActiveByWbsId.mockResolvedValue(sourceTasks.map(taskOf));
    taskFactory.createTaskId.mockResolvedValue(TaskNo.reconstruct('D2-0010'));
    phaseRepository.findByWbsId.mockResolvedValue([
      Phase.createFromDb({ id: 10, name: '設計', code: new PhaseCode('D1'), seq: 1 }),
      Phase.createFromDb({ id: 20, name: '実装', code: new PhaseCode('D2'), seq: 2 }),
    ]);
    wbsAssigneeRepository.findByWbsId.mockResolvedValue([
      WbsAssignee.createFromDb({ id: 5, wbsId, userId: 'u5', userName: '担当 五郎', rate: 1, costPerHour: 7000, seq: 1 }),
    ]);
    systemSettingsRepository.get.mockResolvedValue(SystemSettings.create(7.5, null, { HIGH: 80, MEDIUM: 50, LOW: 20 }));
    evmService.getCurrentProgressHours.mockResolvedValue({
      earnedHours: 540,
      actualHours: 575,
      tasks: [
        { taskId: 1, phaseId: 10, baseManHours: 1000, earnedHours: 500 },
        { taskId: 9, phaseId: 20, baseManHours: 80, earnedHours: 40 },
      ],
    });
    service = new BufferOperationApplicationService(
      bufferPlanRepository as never,
      planChangeRepository as never,
      taskRepository as never,
      taskFactory as never,
      phaseRepository as never,
      wbsAssigneeRepository as never,
      systemSettingsRepository as never,
      evmService as never
    );
  });
  afterEach(() => jest.useRealTimers());

  describe('操作の画面に渡す内容', () => {
    it('バッファの量・リザーブ分析・明細ごとの必要量と解放の上限・入力の選択肢を返す', async () => {
      await expect(service.getOperations(wbsId)).resolves.toEqual({
        planVersion: 4,
        balance: {
          securedHours: 170,
          drawnHours: 80,
          releasedHours: 0,
          unusedHours: 90,
          overrunHours: 35,
          remainingHours: 55,
        },
        // 比率 10% × 残作業 540h ＋ リスク 70% × 100h
        reserve: { requiredHours: 124, differenceHours: -69 },
        items: [
          { itemId: 1, releasedHours: 0, requiredHours: 54, releasableHours: 90 },
          { itemId: 2, releasedHours: 0, requiredHours: 70, releasableHours: 70 },
        ],
        scopeChanges: [],
        phases: [{ id: 10, name: '設計' }, { id: 20, name: '実装' }],
        assignees: [{ id: 5, name: '担当 五郎' }],
      });
    });

    it('未確定（計画がない・計画中・読み込みの間に取り消された）なら null', async () => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(null);
      await expect(service.getOperations(wbsId)).resolves.toBeNull();

      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(false));
      await expect(service.getOperations(wbsId)).resolves.toBeNull();

      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf());
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(ledgerOf(ledgerEntry('CONFIRM_CANCEL', { id: 51 })));
      await expect(service.getOperations(wbsId)).resolves.toBeNull();
    });

    describe('スコープ変更', () => {
      const scopeItem = RatioBufferItem.createForScopeChange(
        { id: 3, title: '追加した範囲のブレ', ratioPct: 10, ratioReason: '当初と同じ', securedHours: 20 },
        { id: 31, deltaHours: 200 }
      ).asAddition();

      beforeEach(() => {
        planChangeRepository.findByWbsId.mockResolvedValue([
          changeOf(30, 20, 40, { confirmationEntryId: 48 }), // 確定し直す前
          changeOf(31, 21, 200),
          changeOf(32, 22, 30),
          changeOf(33, 23, -10), // 削減
          changeOf(34, 24, 15, { category: 'REPLAN' }),
        ]);
        evmService.getCurrentProgressHours.mockResolvedValue({
          earnedHours: 540,
          actualHours: 575,
          tasks: [
            { taskId: 1, phaseId: 10, baseManHours: 1080, earnedHours: 540 },
            { taskId: 21, phaseId: 10, baseManHours: 200, earnedHours: 50 },
            { taskId: 22, phaseId: 10, baseManHours: 30, earnedHours: 0 },
          ],
        });
      });

      it('有効な確定に対する、工数が増えたスコープ変更だけを、新しい順に選べる', async () => {
        bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(true, [ratioItem, riskItem, scopeItem]));

        const operations = await service.getOperations(wbsId);

        expect(operations?.scopeChanges).toEqual([
          { id: 32, changedOn: iso('2026-10-15'), description: '変更32', deltaHours: 30, hasBuffer: false },
          { id: 31, changedOn: iso('2026-10-15'), description: '変更31', deltaHours: 200, hasBuffer: true },
        ]);
      });

      it('追加した範囲の明細があれば、その範囲の残作業を、ほかの比率の明細から除いて計算する', async () => {
        expect((await service.getOperations(wbsId))?.items[0].requiredHours).toBe(72); // 10% ×（540h ＋ 150h ＋ 30h）

        bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(true, [ratioItem, riskItem, scopeItem]));
        const items = (await service.getOperations(wbsId))?.items;
        expect(items?.map(({ requiredHours }) => requiredHours)).toEqual([57, 70, 15]);
      });
    });
  });

  describe('追加', () => {
    const input = (overrides: Partial<BufferAdditionInput> = {}): BufferAdditionInput => ({
      planVersion: 4,
      item: {
        type: 'SCOPE_CHANGE_RATIO',
        title: '追加した範囲のブレ',
        scopeChangeId: 31,
        ratioPct: 10,
        ratioReason: '当初と同じ',
        releaseCondition: null,
      },
      reason: '帳票の追加に伴う決裁の変更',
      approver: '部門長',
      approvedOn: iso('2026-10-16'),
      ...overrides,
    });
    beforeEach(() => planChangeRepository.findByWbsId.mockResolvedValue([changeOf(31, 21, 200)]));

    it('スコープ変更で増えた範囲を対象に、確保量を増やす', async () => {
      await expect(service.addBuffer(wbsId, 'pm-1', input())).resolves.toEqual(ok);

      const [{ item, entry }] = bufferPlanRepository.recordAddition.mock.calls[0];
      expect(item).toMatchObject({ origin: 'ADDITION', scopeChangeId: 31, targetHours: 200, securedHours: 20 });
      expect(entry).toMatchObject({
        type: 'ADDITION',
        entryDate: d('2026-10-20'),
        hours: 20,
        amount: 120000,
        approver: '部門長',
        approvedOn: d('2026-10-16'),
        decidedBy: 'pm-1',
      });
    });

    it('リスクの明細には今のシステム設定の発生確率を、工程の比率には今の基準工数を使う', async () => {
      const risk = { type: 'RISK', ...riskArgs, probabilityLevel: 'MEDIUM' } as const;
      const ratio = { type: 'RATIO', title: 'ブレ', phaseId: 20, ratioPct: 10, ratioReason: '理由', releaseCondition: null } as const;

      await expect(service.addBuffer(wbsId, 'pm-1', input({ item: risk }))).resolves.toEqual(ok);
      await expect(service.addBuffer(wbsId, 'pm-1', input({ item: ratio }))).resolves.toEqual(ok);

      const items = bufferPlanRepository.recordAddition.mock.calls.map(([added]) => added.item);
      expect(items).toEqual([
        expect.objectContaining({ type: 'RISK', probabilityPct: 50, securedHours: 50 }),
        expect.objectContaining({ type: 'RATIO', phaseId: 20, targetHours: 80, securedHours: 8 }),
      ]);
    });

    it.each([
      ['この確定に対するものではない', [changeOf(31, 21, 200, { confirmationEntryId: 48 })]],
      ['スコープ変更ではない', [changeOf(31, 21, 200, { category: 'REPLAN' })]],
      ['記録がない', []],
    ])('対象のスコープ変更が正しくなければ、追加しない：%s', async (_name, changes) => {
      planChangeRepository.findByWbsId.mockResolvedValue(changes);

      await expect(service.addBuffer(wbsId, 'pm-1', input())).resolves.toEqual({
        success: false,
        error: '対象のスコープ変更が見つかりません。画面を読み込み直してください',
      });
      expectNothingSaved();
    });
  });

  describe('取り崩し', () => {
    const input = (overrides: Partial<BufferDrawdownInput> = {}): BufferDrawdownInput => ({
      planVersion: 4,
      hours: 40,
      cause: { type: 'RISK_OCCURRENCE', itemId: 2 },
      reason: '仕様が変わり、作り直しが必要になった',
      task: {
        name: ' 連携処理の再テスト ',
        phaseId: 20,
        assigneeId: 5,
        startDate: iso('2026-10-26'),
        endDate: iso('2026-10-30'),
      },
      acceptsShortage: false,
      ...overrides,
    });
    const refused = async (overrides: Partial<BufferDrawdownInput>, error: string) => {
      await expect(service.drawDown(wbsId, 'pm-1', input(overrides))).resolves.toEqual({ success: false, error });
      expectNothingSaved();
    };

    it('台帳に記録し、取り崩した工数を基準と予定に持つ新しいタスクを作る', async () => {
      await expect(service.drawDown(wbsId, 'pm-1', input())).resolves.toEqual(ok);

      const [drawn, task]: [DrawnBuffer, Task] = bufferPlanRepository.recordDrawdown.mock.calls[0];
      expect(drawn.entry).toMatchObject({
        type: 'DRAWDOWN',
        entryDate: d('2026-10-20'),
        hours: 40,
        amount: 280000, // 担当者の単価 7,000円
        cause: 'RISK_OCCURRENCE',
        itemId: 2,
        task: { taskId: null, taskNo: 'D2-0010', name: '連携処理の再テスト' },
        decidedBy: 'pm-1',
      });
      expect(drawn.occurredRisk?.status).toBe('OCCURRED');
      expect(taskFactory.createTaskId).toHaveBeenCalledWith(wbsId, 20);
      expect(task).toMatchObject({ wbsId, name: '連携処理の再テスト', phaseId: 20, assigneeId: 5 });
      expect([task.taskNo.getValue(), task.getStatus()]).toEqual(['D2-0010', 'NOT_STARTED']);
      expect([task.getKijunStart(), task.getKijunEnd(), task.getKijunKosus()]).toEqual([d('2026-10-26'), d('2026-10-30'), 40]);
      expect([task.getYoteiStart(), task.getYoteiEnd(), task.getYoteiKosus()]).toEqual([d('2026-10-26'), d('2026-10-30'), 40]);
    });

    it('担当者が未定なら、デフォルトの単価で計算する', async () => {
      const { task } = input();
      await service.drawDown(wbsId, 'pm-1', input({ cause: { type: 'OMISSION' }, task: { ...task, assigneeId: null } }));

      const [drawn, created]: [DrawnBuffer, Task] = bufferPlanRepository.recordDrawdown.mock.calls[0];
      expect(drawn.entry.amount).toBe(200000);
      expect(created.assigneeId).toBeUndefined();
    });

    it('現在の超過を引いたバッファ残（55h）を超えるときは、確認してもらう', async () => {
      await refused(
        { hours: 70 },
        'バッファ残（55h）を超えています。上位者へのエスカレーションを検討し、確認のうえで登録してください'
      );

      await expect(service.drawDown(wbsId, 'pm-1', input({ hours: 70, acceptsShortage: true }))).resolves.toEqual(ok);
    });

    it('未使用の枠（90h）を超えるときは、確認しても取り崩せない', async () => {
      await refused(
        { hours: 100, acceptsShortage: true },
        '未使用の枠（90h）を超えるため、取り崩せません。先に「追加」で確保量を増やしてください'
      );
    });

    it('工程・担当者がこのWBSのものでないか、日程が正しくなければ取り崩せない', async () => {
      const { task } = input();
      await refused({ task: { ...task, phaseId: 99 } }, '作るタスクの工程が、このWBSにありません');
      await refused({ task: { ...task, assigneeId: 99 } }, '作るタスクの担当者が、このWBSにいません');
      await refused({ task: { ...task, startDate: iso('2026-10-31') } }, '予定終了日は、予定開始日以降にしてください');
    });
  });

  describe('取り崩しの取り消し', () => {
    const input = (overrides: Partial<BufferDrawdownCancelInput> = {}): BufferDrawdownCancelInput => ({
      planVersion: 4,
      drawdownEntryId: 51,
      reason: '範囲外の作業と分かった',
      task: { handling: 'DELETE' },
      ...overrides,
    });
    const recorded = (): [CanceledDrawdown, DrawdownCancelTaskWrite] =>
      bufferPlanRepository.recordDrawdownCancel.mock.calls[0];

    it('作ったタスクを削除し、進捗履歴に削除の印を残す', async () => {
      await expect(service.cancelDrawdown(wbsId, 'pm-1', input())).resolves.toEqual(ok);

      const [canceled, write] = recorded();
      expect(canceled.entry).toMatchObject({
        type: 'DRAWDOWN_CANCEL',
        entryDate: d('2026-10-20'),
        hours: 80,
        canceledEntryId: 51,
        taskHandling: 'DELETE',
        reason: '範囲外の作業と分かった',
      });
      expect(write).toMatchObject({
        type: 'DELETE',
        tombstone: { wbsId, input: { taskId: 9, taskNo: 'D2-0009', isRemoved: true } },
      });
    });

    it('スコープ変更の記録に付け替えて、タスクを残す（着手済みでもよい）', async () => {
      const approval = { isPaid: true, approver: '部門長', approvedOn: iso('2026-10-19') };
      await expect(
        service.cancelDrawdown(wbsId, 'pm-1', input({ task: { handling: 'RECLASSIFY', approval } }))
      ).resolves.toEqual(ok);

      const [canceled, write] = recorded();
      expect(canceled.entry.taskHandling).toBe('RECLASSIFY');
      if (write.type !== 'RECLASSIFY') throw new Error('付け替えになっていない');
      expect(write.change).toMatchObject({
        wbsId,
        confirmationEntryId: 50,
        changedOn: d('2026-10-20'),
        category: 'SCOPE_CHANGE',
        approval: { ...approval, approvedOn: d('2026-10-19') },
        description: '範囲外の作業と分かった',
        registeredBy: 'pm-1',
        items: [{ type: 'ADD', taskId: 9, taskNo: 'D2-0009', taskName: '連携処理の作り直し' }],
      });
      expect(write.change.deltaHours).toBe(80); // 取り崩し累計から減る分と同じ
    });

    it('付け替えの承認の情報が足りなければ、理由を返す（計画変更のルール）', async () => {
      const approval = { isPaid: true, approver: ' ', approvedOn: iso('2026-10-19') };

      await expect(
        service.cancelDrawdown(wbsId, 'pm-1', input({ task: { handling: 'RECLASSIFY', approval } }))
      ).resolves.toEqual({
        success: false,
        error: 'スコープ変更では、有償か無償か・承認者・承認日を入力してください',
      });
      expectNothingSaved();
    });

    it('すでに取り消した取り崩しか、作ったタスクが見つからなければ、取り消せない', async () => {
      taskRepository.findActiveByWbsId.mockResolvedValue([]);
      await expect(service.cancelDrawdown(wbsId, 'pm-1', input())).resolves.toEqual({
        success: false,
        error: '取り崩しで作ったタスクが見つかりません。画面を読み込み直してください',
      });

      await expect(service.cancelDrawdown(wbsId, 'pm-1', input({ drawdownEntryId: 99 }))).resolves.toMatchObject({
        success: false,
      });
      expectNothingSaved();
    });
  });

  describe('解放', () => {
    const input = { planVersion: 4, itemId: 2, hours: 30, reason: '仕様が確定した' };

    it('明細単位で解放し、台帳に記録する', async () => {
      await expect(service.release(wbsId, 'pm-1', input)).resolves.toEqual(ok);

      expect(bufferPlanRepository.recordRelease.mock.calls[0][0].entry).toMatchObject({
        type: 'RELEASE',
        entryDate: d('2026-10-20'),
        hours: 30,
        amount: 180000,
        itemId: 2,
        reason: '仕様が確定した',
        destination: 'PROFIT_FORECAST',
        decidedBy: 'pm-1',
      });
    });

    it('上限を超えていれば、理由を返す', async () => {
      await expect(service.release(wbsId, 'pm-1', { ...input, hours: 71 })).resolves.toEqual({
        success: false,
        error: 'この明細で解放できるのは、残り 70h までです',
      });
      expectNothingSaved();
    });
  });

  describe('見直し', () => {
    const input = { planVersion: 4, itemId: 2, status: 'OPEN', probabilityLevel: 'HIGH' } as const;
    const reviewed = () => bufferPlanRepository.recordRiskReview.mock.calls[0][0].item;

    it('段階を選び直したら、今のシステム設定の発生確率を記録する。確保量は変えない', async () => {
      await expect(service.reviewRisk(wbsId, { ...input, probabilityLevel: 'LOW' })).resolves.toEqual(ok);

      expect(reviewed()).toMatchObject({ currentProbabilityLevel: 'LOW', currentProbabilityPct: 20, probabilityPct: 70, securedHours: 70 });
    });

    it('段階を変えなければ、今の発生確率を保つ（システム設定が変わっていても）', async () => {
      await expect(service.reviewRisk(wbsId, { ...input, status: 'CLOSED' })).resolves.toEqual(ok);

      expect(reviewed()).toMatchObject({ status: 'CLOSED', currentProbabilityLevel: 'HIGH', currentProbabilityPct: 70 });
    });

    it('前回の見直しで変えた段階のままなら、そのときの発生確率を保つ', async () => {
      const lowered = riskItem.review({ status: 'OPEN', probabilityLevel: 'LOW', probabilityPct: 10 });
      bufferPlanRepository.findByWbsId.mockResolvedValue(planOf(true, [ratioItem, lowered]));

      await service.reviewRisk(wbsId, { ...input, probabilityLevel: 'LOW' });

      expect(reviewed()).toMatchObject({ currentProbabilityLevel: 'LOW', currentProbabilityPct: 10 });
    });

    it('比率の明細は見直しの対象にならない', async () => {
      await expect(service.reviewRisk(wbsId, { ...input, itemId: 1 })).resolves.toEqual({
        success: false,
        error: '見直すリスクの明細が見つかりません',
      });
    });
  });

  describe('どの操作でも', () => {
    const operations: [string, (planVersion: number) => Promise<unknown>, jest.Mock][] = [
      [
        '追加',
        (planVersion) =>
          service.addBuffer(wbsId, 'pm-1', {
            planVersion,
            item: { type: 'RISK', ...riskArgs, probabilityLevel: 'LOW' },
            reason: '理由',
            approver: '部門長',
            approvedOn: iso('2026-10-16'),
          }),
        bufferPlanRepository.recordAddition,
      ],
      [
        '取り崩し',
        (planVersion) =>
          service.drawDown(wbsId, 'pm-1', {
            planVersion,
            hours: 10,
            cause: { type: 'OMISSION' },
            reason: '理由',
            task: { name: 'タスク', phaseId: 10, assigneeId: null, startDate: iso('2026-10-26'), endDate: iso('2026-10-30') },
            acceptsShortage: false,
          }),
        bufferPlanRepository.recordDrawdown,
      ],
      [
        '取り崩しの取り消し',
        (planVersion) =>
          service.cancelDrawdown(wbsId, 'pm-1', {
            planVersion,
            drawdownEntryId: 51,
            reason: '理由',
            task: { handling: 'DELETE' },
          }),
        bufferPlanRepository.recordDrawdownCancel,
      ],
      [
        '解放',
        (planVersion) => service.release(wbsId, 'pm-1', { planVersion, itemId: 2, hours: 10, reason: '理由' }),
        bufferPlanRepository.recordRelease,
      ],
      [
        '見直し',
        (planVersion) => service.reviewRisk(wbsId, { planVersion, itemId: 2, status: 'CLOSED', probabilityLevel: 'HIGH' }),
        bufferPlanRepository.recordRiskReview,
      ],
    ];

    it.each(operations)('%s：確定していなければ、理由を返して何も保存しない', async (_name, run) => {
      for (const plan of [null, planOf(false)]) {
        bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
        await expect(run(4)).resolves.toEqual({
          success: false,
          error: 'バッファ計画が確定していないため、この操作はできません',
        });
      }
      expectNothingSaved();
    });

    it.each(operations)('%s：画面を開いた後に計画が変わっていたら、読み込み直してもらう', async (_name, run) => {
      await expect(run(3)).resolves.toEqual(changedPlan);
      expectNothingSaved();
    });

    it.each(operations)('%s：保存するまでの間に計画が変わっていたら、読み込み直してもらう', async (_name, run, write) => {
      write.mockResolvedValue(false);

      await expect(run(4)).resolves.toEqual(changedPlan);
    });

    it.each(operations)('%s：ルール違反ではない障害は、握りつぶさずに伝える', async (_name, run, write) => {
      write.mockRejectedValue(new Error('接続エラー'));

      await expect(run(4)).rejects.toThrow('接続エラー');
    });
  });
});
