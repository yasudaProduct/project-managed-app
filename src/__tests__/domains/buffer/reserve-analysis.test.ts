import { RatioBufferItem, RiskBufferItem } from '@/domains/buffer/buffer-item';
import { analyzeReserve, type ReserveTask } from '@/domains/buffer/reserve-analysis';

/** 見直し（リザーブ分析。docs/specs/15-buffer.md 7.1・7.5） */
describe('analyzeReserve', () => {
  const risk = (id: number, status: 'OPEN' | 'OCCURRED' | 'CLOSED', probabilityPct: number) =>
    RiskBufferItem.create({
      id,
      title: `リスク${id}`,
      riskDescription: '原因 → 事象 → 影響',
      impactHours: 80,
      impactBreakdown: '内訳',
      probabilityLevel: 'HIGH',
      probabilityPct: 70,
      probabilityReason: '根拠',
      releaseCondition: '条件',
      securedHours: 56,
    }).review({ status, probabilityLevel: 'MEDIUM', probabilityPct });
  const ratio = (id: number, phaseId: number | null, ratioPct = 10) =>
    RatioBufferItem.create({ id, title: `比率${id}`, phaseId, ratioPct, ratioReason: '理由', securedHours: 100, targetHours: 1000 });
  const task = (phaseId: number | null, baseManHours: number, earnedHours: number, scopeChangeId: number | null = null): ReserveTask => ({
    phaseId,
    baseManHours,
    earnedHours,
    scopeChangeId,
  });
  const tasks = [task(1, 600, 440), task(2, 480, 100)]; // BAC 1,080h、EV 540h
  const requiredOf = (items: Parameters<typeof analyzeReserve>[0]['items'], reserveTasks = tasks) =>
    analyzeReserve({ items, tasks: reserveTasks, remainingHours: 0 }).items.map((item) => item.requiredHours);

  it('残っている予備と、残っているリスクの差を示す', () => {
    const result = analyzeReserve({ items: [risk(1, 'OPEN', 40), ratio(2, null)], tasks, remainingHours: 55 });

    expect(result).toEqual({
      items: [
        { itemId: 1, requiredHours: 32 }, // 現在の発生確率 40% × 80h
        { itemId: 2, requiredHours: 54 }, // 10% × 残作業 540h
      ],
      requiredHours: 86,
      remainingHours: 55,
      differenceHours: -31, // 足りない
    });
  });

  it('リスクは、登録時ではなく現在の発生確率で計算し、発生・クローズしたものは 0h にする', () => {
    expect(requiredOf([risk(1, 'OPEN', 10), risk(2, 'OCCURRED', 40), risk(3, 'CLOSED', 40)])).toEqual([8, 0, 0]);
  });

  it('工程を対象にした比率は、その工程の残作業だけで計算する', () => {
    expect(requiredOf([ratio(1, 1), ratio(2, 2)])).toEqual([16, 38]);
  });

  it('進捗だけで必要量が減り、完了すれば 0h になる', () => {
    expect(requiredOf([ratio(1, null)], [task(1, 600, 600), task(2, 480, 480)])).toEqual([0]);
  });

  it('予定を基準より増やしたタスクで出来高が BAC を超えても、必要量はマイナスにしない', () => {
    // 出来高は予定工数で計算するため、基準 600h のタスクが予定 700h で完了すると 700h になる
    expect(requiredOf([ratio(1, null), ratio(2, 1)], [task(1, 600, 700), task(2, 50, 0)])).toEqual([0, 0]);
  });

  it('明細ごとに 0.01h に丸めてから合計する（画面に並ぶ値と合計を一致させる）', () => {
    const result = analyzeReserve({
      items: [ratio(1, null, 7.5), ratio(2, null, 7.5)],
      tasks: [task(1, 33.3, 0)],
      remainingHours: 10,
    });

    expect(result.items.map((item) => item.requiredHours)).toEqual([2.5, 2.5]);
    expect(result).toMatchObject({ requiredHours: 5, differenceHours: 5 });
  });

  describe('スコープ変更で増えた範囲', () => {
    const scope = (id: number, scopeChangeId: number, ratioPct = 10) =>
      RatioBufferItem.createForScopeChange(
        { id, title: '追加した範囲のブレ', ratioPct, ratioReason: '理由' },
        { id: scopeChangeId, deltaHours: 200 }
      ).asAddition();
    const added = [...tasks, task(1, 120, 20, 5), task(2, 80, 0, 5), task(1, 50, 0, 6)];

    it('そのスコープ変更で追加したタスクの残作業で計算し、ほかの比率の明細からは除く（二重に数えない）', () => {
      // WBS全体の比率に残るのは、当初の 540h と、明細を足していないスコープ変更（6）の 50h
      expect(requiredOf([ratio(1, null), scope(2, 5, 20)], added)).toEqual([59, 36]);
    });

    it('工程を対象にした比率からも除く', () => {
      expect(requiredOf([ratio(1, 2), scope(2, 5)], added)).toEqual([38, 18]);
    });

    it('明細を足していなければ、WBS全体の比率に含める', () => {
      expect(requiredOf([ratio(1, null)], added)).toEqual([77]); // 540h ＋ 180h ＋ 50h
    });
  });
});
