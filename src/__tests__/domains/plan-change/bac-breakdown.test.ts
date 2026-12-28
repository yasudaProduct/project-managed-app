import { calculateBacBreakdown } from '@/domains/plan-change/bac-breakdown';

/** BAC の内訳（docs/specs/15-buffer.md 8章） */
describe('calculateBacBreakdown', () => {
  it('当初BACから現在のBACまでの差を、取り崩しと区分ごとの増減で説明する', () => {
    const breakdown = calculateBacBreakdown({
      initialHours: 1000,
      drawnHours: 80,
      changes: [
        { category: 'SCOPE_CHANGE', deltaHours: 200 },
        { category: 'REPLAN', deltaHours: 0 },
        { category: 'CORRECTION', deltaHours: -10 },
        { category: 'SCOPE_CHANGE', deltaHours: -30 },
      ],
      currentHours: 1240,
    });

    expect(breakdown).toEqual({
      initialHours: 1000,
      drawnHours: 80,
      changedHours: { SCOPE_CHANGE: 170, REPLAN: 0, CORRECTION: -10 },
      currentHours: 1240,
      unexplainedHours: 0,
    });
  });

  it('記録のない変更があれば、理由の記録がない差として示す', () => {
    const breakdown = calculateBacBreakdown({
      initialHours: 1000,
      drawnHours: 80,
      changes: [{ category: 'SCOPE_CHANGE', deltaHours: 200 }],
      currentHours: 1265,
    });

    expect(breakdown.unexplainedHours).toBe(-15);
  });

  it('小数の計算誤差を、理由のない差として出さない', () => {
    const breakdown = calculateBacBreakdown({
      initialHours: 0.1,
      drawnHours: 0,
      changes: [{ category: 'SCOPE_CHANGE', deltaHours: 0.2 }],
      currentHours: 0.3,
    });

    expect(breakdown.unexplainedHours).toBe(0);
  });

  it('0.01h より細かい工数（Excel から取り込んだ値など）が積み重なっても、理由のない差として出さない', () => {
    const hours = 25 / 3; // 8.333…h のタスクを4件削除
    const breakdown = calculateBacBreakdown({
      initialHours: 100,
      drawnHours: 0,
      changes: Array.from({ length: 4 }, () => ({ category: 'CORRECTION' as const, deltaHours: -hours })),
      currentHours: 100 - hours * 4,
    });

    expect(breakdown).toMatchObject({ changedHours: { CORRECTION: -33.33 }, currentHours: 66.67, unexplainedHours: 0 });
  });
});
