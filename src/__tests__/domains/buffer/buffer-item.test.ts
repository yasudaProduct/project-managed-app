import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { BufferRuleError } from '@/domains/buffer/buffer-rule-error';

/** バッファの明細（docs/specs/15-buffer.md 5章） */
describe('バッファの明細', () => {
  const tasks = [
    { phaseId: 1, baseManHours: 600 },
    { phaseId: 2, baseManHours: 300 },
    { phaseId: null, baseManHours: 100 },
  ];

  const riskArgs = {
    title: '外部API仕様の確定遅れ',
    riskDescription: '先方の要件が固まらない → 仕様の確定が遅れる → 連携部分を作り直す',
    impactHours: 80,
    impactBreakdown: '連携部分の作り直し 60h、再テスト 20h',
    probabilityLevel: 'MEDIUM' as const,
    probabilityPct: 40,
    probabilityReason: '前回の案件でも遅れた',
    releaseCondition: '外部API仕様の確定',
  };
  const ratioArgs = {
    title: '見積もりのブレ',
    phaseId: null,
    ratioPct: 10,
    ratioReason: '類似案件の見積もり精度が±10%程度',
  };

  describe('リスク', () => {
    it('確保量は、発生確率 × 影響工数（対象のタスクには左右されない）', () => {
      const item = RiskBufferItem.create(riskArgs);

      expect(item.type).toBe('RISK');
      expect(item.calculateSecuredHours(tasks)).toBe(32);
      expect(item.calculateSecuredHours([])).toBe(32);
    });

    it.each([
      ['内容', { title: ' ' }],
      ['リスクの記述', { riskDescription: '' }],
      ['影響工数の内訳', { impactBreakdown: '' }],
      ['発生確率の根拠', { probabilityReason: '　' }],
      ['不要になる条件', { releaseCondition: '' }],
    ])('%sは必須', (label, override) => {
      expect(() => RiskBufferItem.create({ ...riskArgs, ...override })).toThrow(
        new BufferRuleError(`${label}を入力してください`)
      );
    });

    it.each([0, -1, NaN])('影響工数 %p は受け付けない', (impactHours) => {
      expect(() => RiskBufferItem.create({ ...riskArgs, impactHours })).toThrow(BufferRuleError);
    });

    it.each([0, 101, NaN])('発生確率 %p%% は受け付けない', (probabilityPct) => {
      expect(() => RiskBufferItem.create({ ...riskArgs, probabilityPct })).toThrow(BufferRuleError);
    });
  });

  describe('比率', () => {
    it('WBS全体が対象なら、全タスクの基準工数 × 比率', () => {
      const item = RatioBufferItem.create(ratioArgs);

      expect(item.type).toBe('RATIO');
      expect(item.calculateTargetHours(tasks)).toBe(1000);
      expect(item.calculateSecuredHours(tasks)).toBe(100);
    });

    it('工程が対象なら、その工程のタスクの基準工数だけを使う', () => {
      const item = RatioBufferItem.create({ ...ratioArgs, phaseId: 2 });

      expect(item.calculateTargetHours(tasks)).toBe(300);
      expect(item.calculateSecuredHours(tasks)).toBe(30);
    });

    it('確保量は 0.01h 単位に丸める（表示と合計を一致させ、小数の誤差を残さない）', () => {
      const item = RatioBufferItem.create({ ...ratioArgs, ratioPct: 7.5 });

      expect(item.calculateSecuredHours([{ phaseId: 1, baseManHours: 33.3 }])).toBe(2.5);
    });

    it('不要になる条件は任意（比率の必要量は進捗で減るため）', () => {
      expect(RatioBufferItem.create(ratioArgs).releaseCondition).toBeNull();
      expect(RatioBufferItem.create({ ...ratioArgs, releaseCondition: ' ' }).releaseCondition).toBeNull();
    });

    it('比率の理由は必須', () => {
      expect(() => RatioBufferItem.create({ ...ratioArgs, ratioReason: '' })).toThrow(
        new BufferRuleError('比率の理由を入力してください')
      );
    });

    it.each([0, 100.1, NaN])('比率 %p%% は受け付けない', (ratioPct) => {
      expect(() => RatioBufferItem.create({ ...ratioArgs, ratioPct })).toThrow(BufferRuleError);
    });
  });

  describe('確定時の固定', () => {
    it('固定した後は、タスクが変わっても確保量と対象工数が変わらない', () => {
      const fixed = RatioBufferItem.create({ ...ratioArgs, id: 5 }).fix(tasks);
      const moreTasks = [...tasks, { phaseId: 1, baseManHours: 500 }];

      expect(fixed.id).toBe(5);
      expect(fixed.securedHours).toBe(100);
      expect(fixed.targetHours).toBe(1000);
      expect(fixed.calculateSecuredHours(moreTasks)).toBe(100);
      expect(fixed.calculateTargetHours(moreTasks)).toBe(1000);
    });

    it('固定を解くと、またタスクから計算する', () => {
      const unfixed = RatioBufferItem.create(ratioArgs).fix(tasks).unfix();

      expect(unfixed.securedHours).toBeNull();
      expect(unfixed.targetHours).toBeNull();
      expect(unfixed.calculateSecuredHours([{ phaseId: 1, baseManHours: 500 }])).toBe(50);
    });

    it('リスクも、確保量を固定・解除できる', () => {
      const fixed = RiskBufferItem.create({ ...riskArgs, id: 6 }).fix(tasks);

      expect(fixed.securedHours).toBe(32);
      expect(fixed.probabilityPct).toBe(40);
      expect(fixed.unfix().securedHours).toBeNull();
      expect(fixed.unfix().id).toBe(6);
    });
  });

  describe('出どころ', () => {
    it('登録した明細は「当初」で、固定しても変わらない', () => {
      expect(RiskBufferItem.create(riskArgs).origin).toBe('INITIAL');
      expect(RatioBufferItem.create(ratioArgs).fix(tasks).origin).toBe('INITIAL');
    });

    it('確定後に加えた明細は「追加」にする', () => {
      const added = RatioBufferItem.create(ratioArgs).asAddition();

      expect(added.origin).toBe('ADDITION');
      expect(added.fix(tasks).origin).toBe('ADDITION');
      expect(RiskBufferItem.create(riskArgs).asAddition().origin).toBe('ADDITION');
    });
  });

  describe('リスクの見直し', () => {
    it('登録した時点では未発生で、現在の発生確率は登録時と同じ', () => {
      expect(RiskBufferItem.create(riskArgs)).toMatchObject({
        status: 'OPEN',
        currentProbabilityLevel: 'MEDIUM',
        currentProbabilityPct: 40,
      });
    });

    it('状態と現在の発生確率だけを変え、登録時の発生確率と確保量は変えない', () => {
      const reviewed = RiskBufferItem.create({ ...riskArgs, id: 6 })
        .fix(tasks)
        .review({ status: 'CLOSED', probabilityLevel: 'LOW', probabilityPct: 10 });

      expect(reviewed).toMatchObject({
        id: 6,
        status: 'CLOSED',
        currentProbabilityLevel: 'LOW',
        currentProbabilityPct: 10,
        probabilityLevel: 'MEDIUM',
        probabilityPct: 40,
        securedHours: 32,
      });
    });

    it.each([0, 101, 12.5])('現在の発生確率 %p%% は受け付けない', (probabilityPct) => {
      expect(() =>
        RiskBufferItem.create(riskArgs).review({ status: 'OPEN', probabilityLevel: 'LOW', probabilityPct })
      ).toThrow(BufferRuleError);
    });

    it('確定を取り消すと、見直す前に戻る（計画中は登録時の値を編集するため）', () => {
      const unfixed = RiskBufferItem.create(riskArgs)
        .fix(tasks)
        .review({ status: 'OCCURRED', probabilityLevel: 'HIGH', probabilityPct: 70 })
        .unfix();

      expect(unfixed).toMatchObject({ status: 'OPEN', currentProbabilityLevel: 'MEDIUM', currentProbabilityPct: 40 });
    });
  });

  describe('スコープ変更で増えた範囲を対象にした比率', () => {
    const args = { title: '追加機能のブレ', ratioPct: 10, ratioReason: '当初の範囲と同じ' };

    it('対象工数は増えた分だけにする（仕様書の付録：200h × 10% ＝ 20h）', () => {
      const item = RatioBufferItem.createForScopeChange(args, { id: 5, deltaHours: 200 });

      expect(item).toMatchObject({ scopeChangeId: 5, phaseId: null, targetHours: 200 });
      expect(item.calculateSecuredHours(tasks)).toBe(20);
    });

    it.each([0, -30, 0.004])('工数が増えていないスコープ変更（%ph）は、対象にできない', (deltaHours) => {
      expect(() => RatioBufferItem.createForScopeChange(args, { id: 5, deltaHours })).toThrow(
        new BufferRuleError('工数が増えていないスコープ変更は、比率の対象にできません')
      );
    });

    it('ほかの比率の明細は、スコープ変更を対象に持たない', () => {
      expect(RatioBufferItem.create(ratioArgs).scopeChangeId).toBeNull();
    });
  });
});
