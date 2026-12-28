import { ledgerEntry } from '@/__tests__/helpers/buffer-ledger-helper';
import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { BufferLedger, type BufferLedgerEntry } from '@/domains/buffer/buffer-ledger';
import { BufferPlan, type AddBufferInput, type DrawDownInput } from '@/domains/buffer/buffer-plan';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';

/** 確定後のバッファの操作（docs/specs/15-buffer.md 7章。数値は付録の計算例に合わせる） */
describe('BufferPlan の確定後の操作', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const tasks = [{ taskId: 11, taskNo: 'D1-0001', phaseId: 1, baseManHours: 1000, costPerHour: 5000 }];
  // 確保量 170h ＝ 比率 100h ＋ リスク 70h
  const ratio = RatioBufferItem.create({
    id: 1,
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '類似案件の見積もり精度が±10%程度',
  });
  const riskArgs = {
    title: '外部API仕様の確定遅れ',
    riskDescription: '原因 → 事象 → 影響',
    impactHours: 100,
    impactBreakdown: '作り直し 80h、再テスト 20h',
    probabilityLevel: 'HIGH' as const,
    probabilityPct: 70,
    probabilityReason: '前回の案件でも遅れた',
    releaseCondition: '仕様の確定',
  };
  const planning = BufferPlan.createFromDb({
    id: 7,
    wbsId: 3,
    items: [ratio, RiskBufferItem.create({ ...riskArgs, id: 2 })],
    confirmation: null,
    version: 4,
  });
  const { plan, entry: confirmEntry } = planning.confirm({
    tasks,
    hourlyRate: 6000,
    rateMethod: 'AVERAGE_RATE',
    confirmedOn: d('2026-10-01'),
    confirmedBy: 'pm-1',
  });
  const ledgerOf = (...entries: BufferLedgerEntry[]) => new BufferLedger([{ ...confirmEntry, id: 50 }, ...entries]);
  const riskOf = (target: BufferPlan) => target.items.find((item) => item.id === 2) as RiskBufferItem;
  const notConfirmed = new BufferRuleError('バッファ計画が確定していないため、この操作はできません');

  it('スコープ変更で増えた範囲を対象にした明細があるかを見分ける', () => {
    const forScopeChange = RatioBufferItem.createForScopeChange(
      { id: 3, title: '追加機能の見積もりのブレ', ratioPct: 10, ratioReason: '当初の範囲と同じ' },
      { id: 5, deltaHours: 200 }
    );
    const added = BufferPlan.createFromDb({ ...plan, id: 7, items: [...plan.items, forScopeChange] });

    expect(added.hasBufferForScopeChange(5)).toBe(true);
    expect(added.hasBufferForScopeChange(6)).toBe(false);
    expect(plan.hasBufferForScopeChange(5)).toBe(false);
  });

  describe('追加', () => {
    const input = (overrides: Partial<AddBufferInput> = {}): AddBufferInput => ({
      item: RatioBufferItem.createForScopeChange(
        { title: '追加機能の見積もりのブレ', ratioPct: 10, ratioReason: '当初の範囲と同じ' },
        { id: 5, deltaHours: 200 }
      ),
      tasks,
      reason: '帳票の追加に伴う決裁の変更',
      approver: ' 部門長 ',
      approvedOn: d('2026-10-15'),
      addedOn: d('2026-10-20'),
      addedBy: 'pm-1',
      ...overrides,
    });

    it('根拠つきの新しい明細を「追加」として固定し、確保量を台帳に記録する', () => {
      const added = plan.addBuffer(input());

      expect(added.item).toMatchObject({ origin: 'ADDITION', targetHours: 200, securedHours: 20 });
      expect(added.entry).toEqual({
        type: 'ADDITION',
        entryDate: d('2026-10-20'),
        hours: 20,
        amount: 120000, // 20h × 確定時の換算単価 6,000円
        reason: '帳票の追加に伴う決裁の変更',
        decidedBy: 'pm-1',
        itemId: null, // 保存するまで決まらない
        approver: '部門長',
        approvedOn: d('2026-10-15'),
      });
      expect(ledgerOf(added.entry).totals?.hours.secured).toBe(190);
    });

    it('WBS全体や工程を対象にした比率は、今のタスクの工数で固定する', () => {
      const item = RatioBufferItem.create({ title: '見積もりの見直し', phaseId: 1, ratioPct: 5, ratioReason: '精度が低い' });

      const added = plan.addBuffer(input({ item, tasks: [...tasks, { ...tasks[0], taskId: 12, baseManHours: 80 }] }));

      expect(added.item).toMatchObject({ targetHours: 1080, securedHours: 54 });
    });

    it('リスクの明細も追加できる', () => {
      expect(plan.addBuffer(input({ item: RiskBufferItem.create(riskArgs) })).entry.hours).toBe(70);
    });

    it.each([
      ['理由', { reason: ' ' }, '追加の理由を入力してください'],
      ['承認者', { approver: ' ' }, '承認者を入力してください'],
      ['承認日', { approvedOn: new Date(NaN) }, '承認日を入力してください'],
    ])('%sは必須', (_, overrides, message) => {
      expect(() => plan.addBuffer(input(overrides))).toThrow(new BufferRuleError(message));
    });

    it('承認日は登録日以前（当日を含む）', () => {
      expect(() => plan.addBuffer(input({ approvedOn: d('2026-10-20') }))).not.toThrow();
      expect(() => plan.addBuffer(input({ approvedOn: d('2026-10-21') }))).toThrow(
        new BufferRuleError('承認日は、登録日以前の日付にしてください')
      );
    });

    it('確保量が 0h になる明細は追加できない', () => {
      const item = RatioBufferItem.create({ title: 'ブレ', phaseId: 99, ratioPct: 10, ratioReason: '理由' });

      expect(() => plan.addBuffer(input({ item }))).toThrow(new BufferRuleError('確保量が 0h のため、追加できません'));
    });

    it('確定前は、追加ではなく明細を編集する', () => {
      expect(() => planning.addBuffer(input())).toThrow(notConfirmed);
    });
  });

  describe('取り崩し', () => {
    const input = (overrides: Partial<DrawDownInput> = {}): DrawDownInput => ({
      hours: 80,
      cause: { type: 'RISK_OCCURRENCE', itemId: 2 },
      reason: '仕様の変更により、連携部分を作り直す',
      task: { taskNo: 'D3-0005', name: '連携処理の作り直し', costPerHour: 7000 },
      overrunHours: 0,
      acceptsShortage: false,
      drawnOn: d('2026-11-01'),
      drawnBy: 'pm-1',
      ...overrides,
    });

    it('作るタスクと一緒に台帳へ記録し、金額はタスクの単価で求める', () => {
      expect(plan.drawDown(ledgerOf(), input()).entry).toEqual({
        type: 'DRAWDOWN',
        entryDate: d('2026-11-01'),
        hours: 80,
        amount: 560000, // 80h × 担当者の単価 7,000円（BAC に入る金額と一致させる）
        reason: '仕様の変更により、連携部分を作り直す',
        decidedBy: 'pm-1',
        cause: 'RISK_OCCURRENCE',
        itemId: 2,
        task: { taskId: null, taskNo: 'D3-0005', name: '連携処理の作り直し' },
      });
    });

    it('理由が「リスクの発生」なら、対象のリスクを「発生」にする', () => {
      const drawn = plan.drawDown(ledgerOf(), input());

      expect(riskOf(drawn.plan).status).toBe('OCCURRED');
      expect(drawn.occurredRisk).toBe(riskOf(drawn.plan));
      expect(riskOf(plan).status).toBe('OPEN'); // 元の計画は変えない
    });

    it('理由が「計画漏れ」なら、対象の明細を持たず、リスクの状態も変えない', () => {
      const drawn = plan.drawDown(ledgerOf(), input({ cause: { type: 'OMISSION' } }));

      expect(drawn.entry).toMatchObject({ cause: 'OMISSION', itemId: null });
      expect(drawn.occurredRisk).toBeNull();
      expect(riskOf(drawn.plan).status).toBe('OPEN');
    });

    it.each([
      ['比率の明細', 1],
      ['存在しない明細', 99],
    ])('「リスクの発生」の対象に、%sは選べない', (_, itemId) => {
      expect(() => plan.drawDown(ledgerOf(), input({ cause: { type: 'RISK_OCCURRENCE', itemId } }))).toThrow(
        new BufferRuleError('発生したリスクの明細を選んでください')
      );
    });

    describe('上限（80h を取り崩した後。未使用の枠 90h、超過 35h、バッファ残 55h）', () => {
      const ledger = ledgerOf(ledgerEntry('DRAWDOWN', { id: 51, hours: 80 }));
      const draw = (hours: number, acceptsShortage = false) =>
        plan.drawDown(ledger, input({ hours, overrunHours: 35, acceptsShortage })).entry.hours;

      it('バッファ残以内なら取り崩せる', () => {
        expect(draw(40)).toBe(40);
        expect(draw(55)).toBe(55);
      });

      it('バッファ残を超えるときは、不足を承知していれば取り崩せる', () => {
        expect(() => draw(70)).toThrow(
          new BufferRuleError('バッファ残（55h）を超えています。上位者へのエスカレーションを検討し、確認のうえで登録してください')
        );
        expect(draw(70, true)).toBe(70);
      });

      it('未使用の枠を超えるときは、承知していても取り崩せない', () => {
        expect(() => draw(100, true)).toThrow(
          new BufferRuleError('未使用の枠（90h）を超えるため、取り崩せません。先に「追加」で確保量を増やしてください')
        );
      });
    });

    it.each([0, -1, NaN, 0.004])('工数 %p は受け付けない', (hours) => {
      expect(() => plan.drawDown(ledgerOf(), input({ hours }))).toThrow(
        new BufferRuleError('工数は0より大きい数値で入力してください')
      );
    });

    it('工数は 0.01h 単位に丸める', () => {
      expect(plan.drawDown(ledgerOf(), input({ hours: 10.006 })).entry.hours).toBe(10.01);
    });

    it.each([
      ['説明', { reason: ' ' }, '取り崩しの説明を入力してください'],
      ['タスク名', { task: { ...input().task, name: ' ' } }, 'タスク名を入力してください'],
    ])('%sは必須', (_, overrides, message) => {
      expect(() => plan.drawDown(ledgerOf(), input(overrides))).toThrow(new BufferRuleError(message));
    });

    it('確定前は取り崩せない', () => {
      expect(() => planning.drawDown(new BufferLedger([]), input())).toThrow(notConfirmed);
    });
  });

  describe('取り崩しの取り消し', () => {
    const drawdown = ledgerEntry('DRAWDOWN', { id: 51, hours: 80, amount: 560000, itemId: 2, cause: 'RISK_OCCURRENCE' });
    const input = {
      drawdownEntryId: 51,
      taskHandling: 'DELETE' as const,
      reason: '先方が元の仕様に戻した',
      canceledOn: d('2026-11-10'),
      canceledBy: 'pm-1',
    };

    it('元の記録を消さずに、逆向きの記録を足す', () => {
      const canceled = plan.cancelDrawdown(ledgerOf(drawdown), input);

      expect(canceled.entry).toEqual({
        type: 'DRAWDOWN_CANCEL',
        entryDate: d('2026-11-10'),
        hours: 80,
        amount: 560000,
        reason: '先方が元の仕様に戻した',
        decidedBy: 'pm-1',
        canceledEntryId: 51,
        taskHandling: 'DELETE',
      });
      expect(canceled.drawdown).toEqual(drawdown);
      expect(ledgerOf(drawdown, canceled.entry).totals?.hours.drawn).toBe(0);
    });

    it('リスクの状態は自動では戻さない（違うときは見直しで変える）', () => {
      const { plan: drawn } = plan.drawDown(ledgerOf(), {
        hours: 80,
        cause: { type: 'RISK_OCCURRENCE', itemId: 2 },
        reason: '作り直し',
        task: { taskNo: 'D3-0005', name: '作り直し', costPerHour: 7000 },
        overrunHours: 0,
        acceptsShortage: false,
        drawnOn: d('2026-11-01'),
        drawnBy: 'pm-1',
      });

      expect(riskOf(drawn.cancelDrawdown(ledgerOf(drawdown), input).plan).status).toBe('OCCURRED');
    });

    it('すでに取り消した取り崩しと、取り崩しでない記録は取り消せない', () => {
      const canceled = ledgerEntry('DRAWDOWN_CANCEL', { id: 52, canceledEntryId: 51 });
      const notFound = new BufferRuleError('取り消す取り崩しが見つかりません。すでに取り消されている可能性があります');

      expect(() => plan.cancelDrawdown(ledgerOf(drawdown, canceled), input)).toThrow(notFound);
      expect(() => plan.cancelDrawdown(ledgerOf(drawdown), { ...input, drawdownEntryId: 50 })).toThrow(notFound);
    });

    it('理由は必須', () => {
      expect(() => plan.cancelDrawdown(ledgerOf(drawdown), { ...input, reason: ' ' })).toThrow(
        new BufferRuleError('取り消しの理由を入力してください')
      );
    });

    it('確定前は取り消せない', () => {
      expect(() => planning.cancelDrawdown(ledgerOf(drawdown), input)).toThrow(notConfirmed);
    });
  });

  describe('解放', () => {
    const input = {
      itemId: 2,
      hours: 30,
      reason: '仕様が予定どおり確定した',
      releasedOn: d('2026-12-01'),
      releasedBy: 'pm-1',
    };

    it('対象の明細と行き先を台帳に記録する', () => {
      expect(plan.release(ledgerOf(), input).entry).toEqual({
        type: 'RELEASE',
        entryDate: d('2026-12-01'),
        hours: 30,
        amount: 180000,
        reason: '仕様が予定どおり確定した',
        decidedBy: 'pm-1',
        itemId: 2,
        destination: 'PROFIT_FORECAST',
      });
    });

    it('明細の確保量のうち、まだ解放していない分まで解放できる', () => {
      const ledger = ledgerOf(ledgerEntry('RELEASE', { itemId: 2, hours: 50 }), ledgerEntry('RELEASE', { itemId: 1, hours: 60 }));

      expect(plan.release(ledger, { ...input, hours: 20 }).entry.hours).toBe(20);
      expect(() => plan.release(ledger, { ...input, hours: 20.01 })).toThrow(
        new BufferRuleError('この明細で解放できるのは、残り 20h までです')
      );
    });

    it('取り崩しに使った分は解放できない（未使用の枠まで）', () => {
      const ledger = ledgerOf(ledgerEntry('DRAWDOWN', { id: 51, hours: 150 }));

      expect(plan.release(ledger, { ...input, hours: 20 }).entry.hours).toBe(20);
      expect(() => plan.release(ledger, { ...input, hours: 20.01 })).toThrow(
        new BufferRuleError('未使用の枠（20h）を超えて解放できません')
      );
    });

    it('明細ごとに、解放できる工数の上限を示す', () => {
      // 比率 100h のうち 80h を解放した。未使用の枠は 170h − 80h ＝ 90h
      const released = ledgerOf(ledgerEntry('RELEASE', { itemId: 1, hours: 80 }));
      expect([1, 2, 99].map((itemId) => plan.releasableHoursOf(released, itemId))).toEqual([20, 70, 0]);

      // さらに 60h を取り崩すと、未使用の枠の 30h までになる
      const drawn = ledgerOf(ledgerEntry('RELEASE', { itemId: 1, hours: 80 }), ledgerEntry('DRAWDOWN', { id: 52, hours: 60 }));
      expect([1, 2].map((itemId) => plan.releasableHoursOf(drawn, itemId))).toEqual([20, 30]);
    });

    it('この計画にない明細は解放できない', () => {
      expect(() => plan.release(ledgerOf(), { ...input, itemId: 99 })).toThrow(
        new BufferRuleError('明細が見つかりません')
      );
    });

    it('工数と理由は必須', () => {
      expect(() => plan.release(ledgerOf(), { ...input, hours: 0 })).toThrow(
        new BufferRuleError('工数は0より大きい数値で入力してください')
      );
      expect(() => plan.release(ledgerOf(), { ...input, reason: '' })).toThrow(
        new BufferRuleError('解放の理由を入力してください')
      );
    });

    it('確定前は解放できない', () => {
      expect(() => planning.release(new BufferLedger([]), input)).toThrow(notConfirmed);
    });
  });

  describe('リスクの見直し', () => {
    const review = { status: 'CLOSED' as const, probabilityLevel: 'HIGH' as const, probabilityPct: 70 };

    it('対象のリスクの状態と現在の発生確率を変える。確保量は変わらない', () => {
      const reviewed = plan.reviewRisk(2, { status: 'OPEN', probabilityLevel: 'LOW', probabilityPct: 10 });

      expect(reviewed.item).toMatchObject({ id: 2, currentProbabilityPct: 10, securedHours: 70 });
      expect(riskOf(reviewed.plan)).toBe(reviewed.item);
      expect(reviewed.plan.calculateSecuredHours(tasks)).toBe(170);
    });

    it.each([
      ['比率の明細（必要量は進捗から決まる）', 1],
      ['この計画にない明細', 99],
    ])('%sは対象にできない', (_, itemId) => {
      expect(() => plan.reviewRisk(itemId, review)).toThrow(new BufferRuleError('見直すリスクの明細が見つかりません'));
    });

    it('確定前は、明細を直接編集する', () => {
      expect(() => planning.reviewRisk(2, review)).toThrow(notConfirmed);
    });
  });
});
