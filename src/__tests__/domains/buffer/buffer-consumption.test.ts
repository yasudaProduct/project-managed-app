import {
  calculateBufferBalance,
  evaluateBufferConsumption,
  forecastRemainingAtCompletion,
  judgeDrawdown,
} from '@/domains/buffer/buffer-consumption';

/** バッファの消化と判定（docs/specs/15-buffer.md 7.2・9章。数値は付録の計算例） */
describe('evaluateBufferConsumption', () => {
  const margins = { healthyMarginPt: 0, criticalMarginPt: 20 };
  const example = {
    totals: { secured: 170, drawn: 80, released: 0 },
    ev: 540,
    ac: 575,
    bac: 1080,
    margins,
  };

  it('付録の例：取り崩し 80h と超過 35h を消化とみなす', () => {
    const result = evaluateBufferConsumption(example);

    expect(result).toMatchObject({
      secured: 170,
      unused: 90,
      overrun: 35,
      remaining: 55,
      consumed: 115,
      zone: 'warning',
    });
    expect(result.consumptionPct).toBeCloseTo(67.6, 1);
    expect(result.progressPct).toBeCloseTo(50, 5);
  });

  it('付録の例：スコープを 200h 追加すると出来高率が下がり、危険になる', () => {
    const result = evaluateBufferConsumption({ ...example, bac: 1280 });

    expect(result.progressPct).toBeCloseTo(42.2, 1);
    expect(result.zone).toBe('critical');
  });

  it('付録の例：追加した範囲のバッファを 20h 足すと、注意に戻る', () => {
    const result = evaluateBufferConsumption({
      ...example,
      bac: 1280,
      totals: { ...example.totals, secured: 190 },
    });

    expect(result.consumptionPct).toBeCloseTo(60.5, 1);
    expect(result.zone).toBe('warning');
  });

  it('解放は消化に数えず、消化率の分母から外す', () => {
    const result = evaluateBufferConsumption({
      ...example,
      totals: { secured: 170, drawn: 0, released: 70 },
    });

    expect(result.unused).toBe(100);
    expect(result.consumed).toBe(35);
    expect(result.consumptionPct).toBeCloseTo(35, 5);
  });

  it('超過していなければ、超過による消化は 0h', () => {
    const result = evaluateBufferConsumption({
      ...example,
      totals: { secured: 170, drawn: 0, released: 0 },
      ac: 500,
    });

    expect(result).toMatchObject({ overrun: 0, consumed: 0, remaining: 170, consumptionPct: 0, zone: 'healthy' });
  });

  it('使い切った後の不足は、バッファ残のマイナスとして見せる', () => {
    const result = evaluateBufferConsumption({ ...example, ac: 700 });

    expect(result.remaining).toBe(-70);
    expect(result.zone).toBe('critical');
  });

  describe('判定の境界', () => {
    const at = (consumed: number, ev: number, custom = margins) =>
      evaluateBufferConsumption({
        totals: { secured: 100, drawn: consumed, released: 0 },
        ev,
        ac: ev,
        bac: 100,
        margins: custom,
      }).zone;

    it.each([
      [50, 50, 'healthy'], // 消化率 ＝ 出来高率
      [50.1, 50, 'warning'],
      [70, 50, 'warning'], // 出来高率 ＋ 20pt
      [70.1, 50, 'critical'],
      [99.9, 100, 'healthy'],
      [100, 100, 'critical'], // 使い切ったら、進み具合によらず危険
    ])('消化率 %p%%・出来高率 %p%% は %s', (consumed, ev, zone) => {
      expect(at(consumed, ev)).toBe(zone);
    });

    it('プロジェクト設定の境界で判定する', () => {
      const custom = { healthyMarginPt: 10, criticalMarginPt: 30 };

      expect(at(60, 50, custom)).toBe('healthy');
      expect(at(80, 50, custom)).toBe('warning');
      expect(at(80.1, 50, custom)).toBe('critical');
    });
  });

  describe('0 で割る場合', () => {
    it('BAC が 0 なら、出来高率は 0%', () => {
      expect(evaluateBufferConsumption({ ...example, bac: 0, ev: 0, ac: 0 }).progressPct).toBe(0);
    });

    it('すべて解放した後は消化率を出さず、超過があれば危険、なければ健全とする', () => {
      const totals = { secured: 170, drawn: 0, released: 170 };

      expect(evaluateBufferConsumption({ ...example, totals })).toMatchObject({ consumptionPct: null, zone: 'critical' });
      expect(evaluateBufferConsumption({ ...example, totals, ac: 500 })).toMatchObject({
        consumptionPct: null,
        zone: 'healthy',
      });
    });
  });
});

/** バッファ残（docs/specs/15-buffer.md 7.2）。取り崩しの上限の判定とリザーブ分析で使う */
describe('calculateBufferBalance', () => {
  const totals = { secured: 170, drawn: 80, released: 0 };

  it('未使用の枠から、現在の超過を引く', () => {
    expect(calculateBufferBalance(totals, { ev: 540, ac: 575 })).toEqual({ unused: 90, overrun: 35, remaining: 55 });
  });

  it('予算内で進んでいても、余りはバッファ残に足さない', () => {
    expect(calculateBufferBalance(totals, { ev: 540, ac: 500 })).toEqual({ unused: 90, overrun: 0, remaining: 90 });
  });

  it('不足はマイナスで表す', () => {
    expect(calculateBufferBalance(totals, { ev: 540, ac: 640.5 })).toEqual({ unused: 90, overrun: 100.5, remaining: -10.5 });
  });
});

/** 着地見込み（docs/specs/15-buffer.md 9章。数値は付録の例：未使用の枠 90h、EAC 1,150h、BAC 1,080h） */
describe('forecastRemainingAtCompletion', () => {
  it('未使用の枠から、完了時に見込まれる超過を引く', () => {
    expect(forecastRemainingAtCompletion(90, { eac: 1150, bac: 1080 })).toBe(20);
  });

  it('予算内で終わる見込みでも、余りはバッファ残に足さない', () => {
    expect(forecastRemainingAtCompletion(90, { eac: 1000, bac: 1080 })).toBe(90);
  });

  it('足りない見込みはマイナスで表す', () => {
    expect(forecastRemainingAtCompletion(90, { eac: 1200.5, bac: 1080 })).toBe(-30.5);
  });
});

/** 取り崩しの上限（docs/specs/15-buffer.md 7.4。数値は付録の例：未使用の枠 90h、バッファ残 55h） */
describe('judgeDrawdown', () => {
  const limits = { unused: 90, remaining: 55 };

  it.each([
    [40, 'WITHIN_REMAINING'],
    [55, 'WITHIN_REMAINING'],
    [55.01, 'OVER_REMAINING'],
    [70, 'OVER_REMAINING'],
    [90, 'OVER_REMAINING'],
    [90.01, 'OVER_UNUSED'],
    [100, 'OVER_UNUSED'],
  ])('%ph は %s', (hours, expected) => {
    expect(judgeDrawdown(hours, limits)).toBe(expected);
  });

  it('超過が未使用の枠を上回り、バッファ残がマイナスでも、枠の中なら警告にとどめる', () => {
    expect(judgeDrawdown(10, { unused: 90, remaining: -20 })).toBe('OVER_REMAINING');
  });
});
