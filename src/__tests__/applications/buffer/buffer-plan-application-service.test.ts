import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import 'reflect-metadata';
import { BufferPlanApplicationService } from '@/applications/buffer/buffer-plan-application-service';
import type { BufferItemInput } from '@/applications/buffer/buffer-plan-dto';
import type { BufferSourceTask } from '@/domains/buffer/buffer-baseline';
import { RatioBufferItem, RiskBufferItem, type BufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { Phase } from '@/domains/phase/phase';
import { PhaseCode } from '@/domains/phase/phase-code';
import { SystemSettings } from '@/domains/system-settings/system-settings';
import { User } from '@/domains/user/user';
import { Wbs } from '@/domains/wbs/wbs';
import { WbsAssignee } from '@/domains/wbs/wbs-assignee';

/** バッファ計画のユースケース（docs/specs/15-buffer.md 5章・6章） */
describe('BufferPlanApplicationService', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const wbsId = 3;

  const riskItem = RiskBufferItem.create({
    id: 1,
    title: '外部API仕様の確定遅れ',
    riskDescription: '原因 → 事象 → 影響',
    impactHours: 80,
    impactBreakdown: '作り直し 80h',
    probabilityLevel: 'MEDIUM',
    probabilityPct: 40,
    probabilityReason: '前回も遅れた',
    releaseCondition: '仕様の確定',
  });
  const ratioItem = RatioBufferItem.create({
    id: 2,
    title: '見積もりのブレ',
    phaseId: 10,
    ratioPct: 10,
    ratioReason: '過去の実績',
  });
  const planOf = (items: BufferItem[], version = 4) =>
    BufferPlan.createFromDb({ id: 7, wbsId, items, confirmation: null, version });

  const sourceTasks: BufferSourceTask[] = [
    {
      taskId: 11,
      taskNo: 'D1-0001',
      name: '設計',
      phaseId: 10,
      costPerHour: 5000,
      baseline: { startDate: d('2026-10-01'), endDate: d('2026-10-05'), manHours: 600 },
      plan: { startDate: d('2026-10-01'), endDate: d('2026-10-05'), manHours: 650 },
    },
    {
      taskId: 12,
      taskNo: 'D2-0001',
      name: '実装',
      phaseId: 20,
      costPerHour: 7000,
      baseline: null,
      plan: { startDate: d('2026-10-06'), endDate: d('2026-10-20'), manHours: 400 },
    },
  ];

  // 確保量 32h（リスク）＋ 60h（設計 600h × 10%）、単価は (5,000 ＋ 7,000) ÷ 2
  const summary = {
    version: 4,
    securedHours: 92,
    securedAmount: 552000,
    initialBacHours: 1000,
    initialBacAmount: 5800000,
    hourlyRate: 6000,
  };

  const riskInput: BufferItemInput = {
    type: 'RISK',
    title: '主要メンバーの離脱',
    riskDescription: '原因 → 事象 → 影響',
    impactHours: 150,
    impactBreakdown: '引き継ぎ 150h',
    probabilityLevel: 'LOW',
    probabilityReason: '予定はない',
    releaseCondition: '結合テストの完了',
  };
  const ratioInput: BufferItemInput = {
    type: 'RATIO',
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '過去の実績',
    releaseCondition: null,
  };

  const bufferPlanRepository = {
    findByWbsId: jest.fn(),
    findLedgerByWbsId: jest.fn(),
    findSourceTasks: jest.fn(),
    addItem: jest.fn(),
    updateItem: jest.fn(),
    deleteItem: jest.fn(),
    confirm: jest.fn(),
    cancelConfirmation: jest.fn(),
  };
  const wbsRepository = { findById: jest.fn() };
  const wbsAssigneeRepository = { findByWbsId: jest.fn() };
  const phaseRepository = { findByWbsId: jest.fn() };
  const projectSettingsRepository = { findByProjectId: jest.fn() };
  const systemSettingsRepository = { get: jest.fn() };
  const userRepository = { findById: jest.fn() };
  let service: BufferPlanApplicationService;

  beforeEach(() => {
    jest.resetAllMocks();
    bufferPlanRepository.findByWbsId.mockResolvedValue(planOf([riskItem, ratioItem]));
    bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(new BufferLedger([]));
    bufferPlanRepository.findSourceTasks.mockResolvedValue(sourceTasks);
    for (const write of ['addItem', 'updateItem', 'deleteItem', 'confirm', 'cancelConfirmation'] as const) {
      bufferPlanRepository[write].mockResolvedValue(true);
    }
    wbsRepository.findById.mockResolvedValue(Wbs.createFromDb({ id: wbsId, name: 'WBS', projectId: 'p1' }));
    wbsAssigneeRepository.findByWbsId.mockResolvedValue([
      WbsAssignee.create({ wbsId, userId: 'u1', rate: 1, costPerHour: 5000 }),
      WbsAssignee.create({ wbsId, userId: 'u2', rate: 1, costPerHour: 7000 }),
    ]);
    phaseRepository.findByWbsId.mockResolvedValue([
      Phase.createFromDb({ id: 10, name: '設計', code: new PhaseCode('D1'), seq: 1 }),
      Phase.createFromDb({ id: 20, name: '実装', code: new PhaseCode('D2'), seq: 2 }),
    ]);
    projectSettingsRepository.findByProjectId.mockResolvedValue(null);
    systemSettingsRepository.get.mockResolvedValue(
      SystemSettings.create(7.5, null, { HIGH: 80, MEDIUM: 50, LOW: 20 })
    );
    userRepository.findById.mockImplementation(async (id: string) =>
      id === 'pm-1'
        ? User.createFromDb({ id, name: 'pm', displayName: '山田PM', email: 'pm@example.com', costPerHour: 5000 })
        : null
    );
    service = new BufferPlanApplicationService(
      bufferPlanRepository as never,
      wbsRepository as never,
      wbsAssigneeRepository as never,
      phaseRepository as never,
      projectSettingsRepository as never,
      systemSettingsRepository as never,
      userRepository as never
    );
  });

  describe('getBufferPlan', () => {
    it('計画がまだなければ、明細のない計画中として返す', async () => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(null);

      await expect(service.getBufferPlan(wbsId)).resolves.toEqual({
        status: 'PLANNING',
        items: [],
        securedHours: 0,
        bacHours: 1000,
        confirmation: null,
        canCancelConfirmation: false,
        history: [],
        probabilityPcts: { HIGH: 80, MEDIUM: 50, LOW: 20 },
      });
    });

    it('計画中は、今のタスクから明細ごとの確保量を計算する（基準がなければ予定で代用する）', async () => {
      const result = await service.getBufferPlan(wbsId);

      expect(result.securedHours).toBe(92);
      expect(result.items).toEqual([
        expect.objectContaining({
          id: 1,
          type: 'RISK',
          origin: 'INITIAL',
          securedHours: 32,
          probabilityPct: 40,
          impactHours: 80,
          status: 'OPEN',
          currentProbabilityLevel: 'MEDIUM',
          currentProbabilityPct: 40,
        }),
        expect.objectContaining({
          id: 2,
          type: 'RATIO',
          origin: 'INITIAL',
          securedHours: 60,
          targetHours: 600,
          phaseId: 10,
          phaseName: '設計',
          scopeChangeId: null,
        }),
      ]);
    });

    it('確定後は、固定した値と台帳の履歴（判断者は表示名）を返す', async () => {
      const confirmed = planOf([riskItem, ratioItem]).confirm({
        tasks: [{ taskId: 11, taskNo: 'D1-0001', phaseId: 10, baseManHours: 600, costPerHour: 5000 }],
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: 'pm-1',
      });
      bufferPlanRepository.findByWbsId.mockResolvedValue(confirmed.plan);
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(new BufferLedger([{ id: 90, ...confirmed.entry }]));

      const result = await service.getBufferPlan(wbsId);

      expect(result.status).toBe('CONFIRMED');
      expect(result.confirmation).toEqual({
        initialBacHours: 600,
        initialBacAmount: 3000000,
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
      });
      expect(result.canCancelConfirmation).toBe(true);
      expect(result.history).toEqual([
        {
          id: 90,
          type: 'CONFIRM',
          entryDate: '2026-10-01T00:00:00.000Z',
          hours: 92,
          amount: 552000,
          reason: null,
          decidedBy: '山田PM',
        },
      ]);
    });

    it('確定後の操作は、種類ごとの内容（対象の明細・作ったタスクなど）と一緒に返す', async () => {
      const addition = RatioBufferItem.createForScopeChange(
        { id: 3, title: '追加した範囲のブレ', ratioPct: 10, ratioReason: '当初と同じ', securedHours: 20 },
        { id: 31, deltaHours: 200 }
      ).asAddition();
      const { plan } = planOf([riskItem.occur(), ratioItem, addition]).confirm({
        tasks: [{ taskId: 11, taskNo: 'D1-0001', phaseId: 10, baseManHours: 600, costPerHour: 5000 }],
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: 'pm-1',
      });
      bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
      const task = { taskId: 100, taskNo: 'D1-0100', name: '連携処理の作り直し' };
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(
        new BufferLedger([
          ledgerEntry('CONFIRM', { id: 90 }),
          ledgerEntry('ADDITION', { id: 91, itemId: 3, approver: '部門長', approvedOn: d('2026-10-15') }),
          ledgerEntry('DRAWDOWN', { id: 92, cause: 'RISK_OCCURRENCE', itemId: 1, task }),
          ledgerEntry('DRAWDOWN', { id: 93, cause: 'OMISSION', itemId: null, task: { ...task, taskId: 101 } }),
          ledgerEntry('DRAWDOWN_CANCEL', { id: 94, canceledEntryId: 93, taskHandling: 'RECLASSIFY' }),
          ledgerEntry('RELEASE', { id: 95, itemId: 2 }),
        ])
      );

      const { items, history } = await service.getBufferPlan(wbsId);

      expect(items[0]).toMatchObject({ status: 'OCCURRED' });
      expect(items[2]).toMatchObject({ origin: 'ADDITION', scopeChangeId: 31, targetHours: 200, securedHours: 20 });
      expect(history.slice(1)).toEqual([
        expect.objectContaining({
          type: 'ADDITION',
          itemTitle: '追加した範囲のブレ',
          approver: '部門長',
          approvedOn: '2026-10-15T00:00:00.000Z',
        }),
        expect.objectContaining({
          type: 'DRAWDOWN',
          cause: 'RISK_OCCURRENCE',
          itemTitle: '外部API仕様の確定遅れ',
          taskNo: 'D1-0100',
          taskName: '連携処理の作り直し',
          isCanceled: false,
        }),
        expect.objectContaining({ type: 'DRAWDOWN', cause: 'OMISSION', itemTitle: null, isCanceled: true }),
        expect.objectContaining({ type: 'DRAWDOWN_CANCEL', canceledEntryId: 93, taskHandling: 'RECLASSIFY' }),
        expect.objectContaining({ type: 'RELEASE', itemTitle: '見積もりのブレ', destination: 'PROFIT_FORECAST' }),
      ]);
    });

    it('台帳に操作があれば取り消せないと返し、削除済みの判断者はIDで返す', async () => {
      const { plan, entry } = planOf([riskItem]).confirm({
        tasks: [{ taskId: 11, taskNo: 'D1-0001', phaseId: 10, baseManHours: 600, costPerHour: 5000 }],
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: 'gone',
      });
      bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(new BufferLedger([{ id: 90, ...entry }, ledgerEntry('RELEASE', { id: 91 })]));

      const result = await service.getBufferPlan(wbsId);

      expect(result.canCancelConfirmation).toBe(false);
      expect(result.history[0].decidedBy).toBe('gone');
    });
  });

  describe('明細の登録', () => {
    it('リスクの明細には、登録した時点の発生確率の値（システム設定）を記録する', async () => {
      await expect(service.addItem(wbsId, riskInput)).resolves.toEqual({ success: true, data: undefined });

      const [, item] = bufferPlanRepository.addItem.mock.calls[0];
      expect(item).toMatchObject({ type: 'RISK', probabilityLevel: 'LOW', probabilityPct: 20 });
    });

    it('比率の明細を登録する', async () => {
      await expect(service.addItem(wbsId, { ...ratioInput, phaseId: 20 })).resolves.toEqual({
        success: true,
        data: undefined,
      });

      expect(bufferPlanRepository.addItem).toHaveBeenCalledWith(
        wbsId,
        expect.objectContaining({ type: 'RATIO', phaseId: 20, ratioPct: 10 })
      );
    });

    it('この WBS にない工程は対象にできない', async () => {
      await expect(service.addItem(wbsId, { ...ratioInput, phaseId: 99 })).resolves.toEqual({
        success: false,
        error: '対象の工程がこのWBSにありません',
      });
      expect(bufferPlanRepository.addItem).not.toHaveBeenCalled();
    });

    it('明細のルールに反する入力は、理由を返して登録しない', async () => {
      await expect(service.addItem(wbsId, { ...riskInput, releaseCondition: ' ' })).resolves.toEqual({
        success: false,
        error: '不要になる条件を入力してください',
      });
      expect(bufferPlanRepository.addItem).not.toHaveBeenCalled();
    });

    it('存在しない WBS には登録できない', async () => {
      wbsRepository.findById.mockResolvedValue(null);

      await expect(service.addItem(wbsId, ratioInput)).resolves.toEqual({ success: false, error: 'WBSが見つかりません' });
    });

    it('確定済みの計画には登録できない', async () => {
      bufferPlanRepository.addItem.mockResolvedValue(false);

      await expect(service.addItem(wbsId, ratioInput)).resolves.toEqual({
        success: false,
        error: 'バッファ計画が確定されているか、変更されています。画面を読み込み直してください',
      });
    });

    it('予期しない障害は、Result に変えずに伝える', async () => {
      bufferPlanRepository.addItem.mockRejectedValue(new Error('DB down'));

      await expect(service.addItem(wbsId, ratioInput)).rejects.toThrow('DB down');
    });
  });

  describe('明細の更新・削除', () => {
    it('発生確率の段階を変えなければ、登録時の値を保つ（システム設定が変わっていても）', async () => {
      await service.updateItem(wbsId, 1, { ...riskInput, probabilityLevel: 'MEDIUM' });

      expect(bufferPlanRepository.updateItem).toHaveBeenCalledWith(
        wbsId,
        expect.objectContaining({ id: 1, title: '主要メンバーの離脱', probabilityLevel: 'MEDIUM', probabilityPct: 40 })
      );
    });

    it('段階を変えたら、今のシステム設定の値で登録し直す', async () => {
      await service.updateItem(wbsId, 1, { ...riskInput, probabilityLevel: 'HIGH' });

      expect(bufferPlanRepository.updateItem).toHaveBeenCalledWith(
        wbsId,
        expect.objectContaining({ probabilityLevel: 'HIGH', probabilityPct: 80 })
      );
    });

    it('この計画にない明細は更新できない', async () => {
      await expect(service.updateItem(wbsId, 99, ratioInput)).resolves.toEqual({
        success: false,
        error: '明細が見つかりません',
      });
      expect(bufferPlanRepository.updateItem).not.toHaveBeenCalled();
    });

    it('明細を削除する', async () => {
      await expect(service.deleteItem(wbsId, 1)).resolves.toEqual({ success: true, data: undefined });
      expect(bufferPlanRepository.deleteItem).toHaveBeenCalledWith(wbsId, 1);

      bufferPlanRepository.deleteItem.mockResolvedValue(false);
      await expect(service.deleteItem(wbsId, 1)).resolves.toMatchObject({ success: false });
    });
  });

  describe('確定の確認', () => {
    it('確定すると固定される値と、基準を補うタスクの一覧を返す', async () => {
      await expect(service.previewConfirmation(wbsId)).resolves.toEqual({
        success: true,
        data: {
          summary,
          rateMethod: 'AVERAGE_RATE',
          baselineFills: [
            {
              taskId: 12,
              taskNo: 'D2-0001',
              name: '実装',
              startDate: '2026-10-06T00:00:00.000Z',
              endDate: '2026-10-20T00:00:00.000Z',
              manHours: 400,
            },
          ],
        },
      });
      expect(bufferPlanRepository.confirm).not.toHaveBeenCalled();
    });

    it('プロジェクト設定がデフォルト単価なら、その単価で換算する', async () => {
      projectSettingsRepository.findByProjectId.mockResolvedValue({ evmBufferCostMethod: 'DEFAULT_RATE' });

      const result = await service.previewConfirmation(wbsId);

      expect(result).toMatchObject({
        success: true,
        data: { rateMethod: 'DEFAULT_RATE', summary: { hourlyRate: 5000, securedAmount: 460000 } },
      });
    });

    it('明細がなければ、確定できない理由を返す', async () => {
      bufferPlanRepository.findByWbsId.mockResolvedValue(null);

      await expect(service.previewConfirmation(wbsId)).resolves.toEqual({
        success: false,
        error: 'バッファの明細がないため、確定できません',
      });
    });

    it('基準も予定もないタスクがあれば、タスクNoを挙げて確定できないと返す', async () => {
      bufferPlanRepository.findSourceTasks.mockResolvedValue([
        ...sourceTasks,
        { ...sourceTasks[0], taskId: 13, taskNo: 'D3-0001', baseline: null, plan: null },
      ]);

      await expect(service.previewConfirmation(wbsId)).resolves.toEqual({
        success: false,
        error: '基準も予定も入力されていないタスクがあるため、確定できません（D3-0001）',
      });
    });
  });

  describe('確定', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-10-01T23:30:00.000Z')); // 日本時間では 10/2 の朝
    });
    afterEach(() => jest.useRealTimers());

    it('確認した内容のまま確定し、確定日は日本時間の今日にする', async () => {
      await expect(service.confirm(wbsId, 'pm-1', summary)).resolves.toEqual({ success: true, data: undefined });

      const [confirmed, fills] = bufferPlanRepository.confirm.mock.calls[0];
      expect(confirmed.entry).toEqual({
        type: 'CONFIRM',
        entryDate: d('2026-10-02'),
        hours: 92,
        amount: 552000,
        reason: null,
        decidedBy: 'pm-1',
      });
      expect(confirmed.plan.version).toBe(4);
      expect(confirmed.baselineTasks.map((task: { baseManHours: number }) => task.baseManHours)).toEqual([600, 400]);
      expect(fills.map((fill: { taskId: number }) => fill.taskId)).toEqual([12]);
    });

    it.each([
      ['明細', { version: 3 }],
      ['タスクの工数', { initialBacHours: 990 }],
      ['単価', { hourlyRate: 5500 }],
    ])('確認した後に%sが変わっていたら、確定せずに確認し直してもらう', async (_, reviewed) => {
      await expect(service.confirm(wbsId, 'pm-1', { ...summary, ...reviewed })).resolves.toEqual({
        success: false,
        error: '確認した後に、明細・タスク・単価のいずれかが変わりました。もう一度内容を確認してください',
      });
      expect(bufferPlanRepository.confirm).not.toHaveBeenCalled();
    });

    it('保存の直前に計画が変わっていたら、確定できないと返す', async () => {
      bufferPlanRepository.confirm.mockResolvedValue(false);

      await expect(service.confirm(wbsId, 'pm-1', summary)).resolves.toMatchObject({ success: false });
    });
  });

  describe('確定の取り消し', () => {
    const confirmedPlan = () =>
      planOf([riskItem, ratioItem]).confirm({
        tasks: [{ taskId: 11, taskNo: 'D1-0001', phaseId: 10, baseManHours: 600, costPerHour: 5000 }],
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
        confirmedOn: d('2026-10-01'),
        confirmedBy: 'pm-1',
      });

    it('理由を付けて取り消す', async () => {
      const { plan, entry } = confirmedPlan();
      bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
      bufferPlanRepository.findLedgerByWbsId.mockResolvedValue(new BufferLedger([entry]));

      await expect(service.cancelConfirmation(wbsId, 'pm-1', '入力の誤り')).resolves.toEqual({
        success: true,
        data: undefined,
      });

      const [canceled] = bufferPlanRepository.cancelConfirmation.mock.calls[0];
      expect(canceled.plan.status).toBe('PLANNING');
      expect(canceled.entry).toMatchObject({ type: 'CONFIRM_CANCEL', reason: '入力の誤り', decidedBy: 'pm-1', hours: 92 });
    });

    it('計画を台帳より先に読む（間に操作が記録されても、版の照合で検出できるように）', async () => {
      const { plan, entry } = confirmedPlan();
      bufferPlanRepository.findByWbsId.mockResolvedValue(plan);
      bufferPlanRepository.findLedgerByWbsId.mockImplementation(async () => {
        await expect(bufferPlanRepository.findByWbsId.mock.results[0].value).resolves.toBe(plan);
        return new BufferLedger([entry]);
      });

      await service.cancelConfirmation(wbsId, 'pm-1', '入力の誤り');

      expect(bufferPlanRepository.findByWbsId.mock.invocationCallOrder[0]).toBeLessThan(
        bufferPlanRepository.findLedgerByWbsId.mock.invocationCallOrder[0]
      );
    });

    it('確定していなければ、理由を返す', async () => {
      await expect(service.cancelConfirmation(wbsId, 'pm-1', '誤り')).resolves.toEqual({
        success: false,
        error: 'バッファ計画は確定していません',
      });

      bufferPlanRepository.findByWbsId.mockResolvedValue(null);
      await expect(service.cancelConfirmation(wbsId, 'pm-1', '誤り')).resolves.toEqual({
        success: false,
        error: 'バッファ計画は確定していません',
      });
    });
  });
});
