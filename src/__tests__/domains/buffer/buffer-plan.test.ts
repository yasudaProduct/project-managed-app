import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger } from '@/domains/buffer/buffer-ledger';
import { BufferPlan } from '@/domains/buffer/buffer-plan';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';

/** バッファ計画の確定と取り消し（docs/specs/15-buffer.md 6章） */
describe('BufferPlan', () => {
  // 仕様書5章の例：タスク合計 1,000h、比率 100h ＋ リスク 32h ＋ リスク 15h ＝ 147h
  const ratio = RatioBufferItem.create({
    id: 1,
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '類似案件の見積もり精度が±10%程度',
  });
  const risk = (id: number, title: string, probabilityPct: number, impactHours: number) =>
    RiskBufferItem.create({
      id,
      title,
      riskDescription: '原因 → 事象 → 影響',
      impactHours,
      impactBreakdown: '対応の内訳',
      probabilityLevel: probabilityPct === 40 ? 'MEDIUM' : 'LOW',
      probabilityPct,
      probabilityReason: '根拠',
      releaseCondition: '条件',
    });
  const items = [ratio, risk(2, '外部API仕様の確定遅れ', 40, 80), risk(3, '主要メンバーの離脱', 10, 150)];
  const tasks = [
    { taskId: 11, taskNo: 'D1-0001', phaseId: 1, baseManHours: 600, costPerHour: 5000 },
    { taskId: 12, taskNo: 'D2-0001', phaseId: 2, baseManHours: 400, costPerHour: 7000 },
  ];
  const planning = () => BufferPlan.createFromDb({ id: 7, wbsId: 3, items, confirmation: null, version: 4 });
  const confirmInput = {
    tasks,
    hourlyRate: 6000,
    rateMethod: 'AVERAGE_RATE' as const,
    confirmedOn: new Date('2026-10-01T00:00:00.000Z'),
    confirmedBy: 'pm-1',
  };
  const cancelInput = {
    canceledOn: new Date('2026-10-02T00:00:00.000Z'),
    canceledBy: 'pm-1',
    reason: '影響工数の入力を誤った',
  };

  it('新しい計画は計画中で、明細を編集できる', () => {
    const plan = BufferPlan.create(3);

    expect(plan.status).toBe('PLANNING');
    expect(plan.items).toEqual([]);
    expect(() => plan.assertItemsEditable()).not.toThrow();
  });

  it('計画中の確保量は、今のタスクから計算した明細の合計', () => {
    expect(planning().calculateSecuredHours(tasks)).toBe(147);
  });

  describe('確定', () => {
    it('確保量・当初BAC・換算単価を固定し、台帳に確定を記録する', () => {
      const { plan, entry } = planning().confirm(confirmInput);

      expect(plan.status).toBe('CONFIRMED');
      expect(plan.confirmation).toEqual({
        initialBacHours: 1000,
        initialBacAmount: 5800000, // 600h × 5,000円 ＋ 400h × 7,000円
        hourlyRate: 6000,
        rateMethod: 'AVERAGE_RATE',
      });
      expect(plan.items.map((item) => item.securedHours)).toEqual([100, 32, 15]);
      expect(entry).toEqual({
        type: 'CONFIRM',
        entryDate: confirmInput.confirmedOn,
        hours: 147,
        amount: 882000, // 147h × 6,000円
        reason: null,
        decidedBy: 'pm-1',
      });
    });

    it('確定時のタスク一覧として、全タスクを記録する', () => {
      expect(planning().confirm(confirmInput).baselineTasks).toEqual(tasks);
    });

    it('元の計画は変えず、同時に変更されたことを検出するためのバージョンを引き継ぐ', () => {
      const before = planning();
      const { plan } = before.confirm(confirmInput);

      expect(before.status).toBe('PLANNING');
      expect(plan.id).toBe(7);
      expect(plan.version).toBe(4);
    });

    it('確定した後は、明細を編集できず、もう一度確定することもできない', () => {
      const { plan } = planning().confirm(confirmInput);

      expect(() => plan.assertItemsEditable()).toThrow(
        new BufferRuleError('バッファ計画は確定済みのため、明細を変更できません')
      );
      expect(() => plan.confirm(confirmInput)).toThrow(
        new BufferRuleError('バッファ計画はすでに確定しています')
      );
    });

    it('確定した後は、タスクが増えても確保量は変わらない', () => {
      const { plan } = planning().confirm(confirmInput);

      expect(plan.calculateSecuredHours([...tasks, { ...tasks[0], taskId: 13, baseManHours: 500 }])).toBe(147);
    });

    it('明細がなければ確定できない', () => {
      expect(() => BufferPlan.create(3).confirm(confirmInput)).toThrow(
        new BufferRuleError('バッファの明細がないため、確定できません')
      );
    });

    it('タスクの基準工数の合計が 0h なら確定できない（当初BACを記録できない）', () => {
      expect(() => planning().confirm({ ...confirmInput, tasks: [] })).toThrow(
        new BufferRuleError('タスクの基準工数の合計が 0h のため、確定できません')
      );
    });

    it('確保量が 0h なら確定できない（対象の工程にタスクがない場合など）', () => {
      const plan = BufferPlan.createFromDb({
        id: 7,
        wbsId: 3,
        items: [RatioBufferItem.create({ title: 'ブレ', phaseId: 99, ratioPct: 10, ratioReason: '理由' })],
        confirmation: null,
        version: 0,
      });

      expect(() => plan.confirm(confirmInput)).toThrow(
        new BufferRuleError('確保量が 0h のため、確定できません')
      );
    });
  });

  describe('確定の取り消し', () => {
    it('計画中に戻して固定を解き、台帳に取り消しを記録する', () => {
      const confirmed = planning().confirm(confirmInput);
      const { plan, entry } = confirmed.plan.cancelConfirmation(new BufferLedger([confirmed.entry]), cancelInput);

      expect(plan.status).toBe('PLANNING');
      expect(plan.confirmation).toBeNull();
      expect(plan.items.map((item) => item.securedHours)).toEqual([null, null, null]);
      expect(entry).toEqual({
        type: 'CONFIRM_CANCEL',
        entryDate: cancelInput.canceledOn,
        hours: 147,
        amount: 882000,
        reason: '影響工数の入力を誤った',
        decidedBy: 'pm-1',
      });
    });

    it('台帳に操作が1件でもあれば取り消せない', () => {
      const { plan, entry } = planning().confirm(confirmInput);
      const ledger = new BufferLedger([entry, ledgerEntry('RELEASE')]);

      expect(() => plan.cancelConfirmation(ledger, cancelInput)).toThrow(
        new BufferRuleError('確定後にバッファの操作が記録されているため、確定を取り消せません')
      );
    });

    it('確定していなければ取り消せない', () => {
      expect(() => planning().cancelConfirmation(new BufferLedger([]), cancelInput)).toThrow(
        new BufferRuleError('バッファ計画は確定していません')
      );
    });

    it('理由は必須', () => {
      const { plan, entry } = planning().confirm(confirmInput);

      expect(() =>
        plan.cancelConfirmation(new BufferLedger([entry]), { ...cancelInput, reason: ' ' })
      ).toThrow(new BufferRuleError('取り消しの理由を入力してください'));
    });
  });
});
