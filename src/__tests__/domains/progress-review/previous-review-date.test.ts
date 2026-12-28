import { previousReviewDate, reviewDatesSince } from '@/domains/progress-review/previous-review-date';

/**
 * 前回の確認時点（進捗確認サイクルから決める）。
 * 「前回からの変化」の比較基準に使う。日付は暦日（UTC深夜0時）。
 */
describe('previousReviewDate', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  // 土日を休みとする判定
  const isBusinessDay = (date: Date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6;

  it('日次は前営業日（月曜なら前週の金曜）', () => {
    expect(iso(previousReviewDate('DAILY', d('2026-10-28'), isBusinessDay))).toBe('2026-10-27');
    expect(iso(previousReviewDate('DAILY', d('2026-11-02'), isBusinessDay))).toBe('2026-10-30');
  });

  it('週次は7日前', () => {
    expect(iso(previousReviewDate('WEEKLY', d('2026-10-31'), isBusinessDay))).toBe('2026-10-24');
  });

  it('月次は1ヶ月前（同じ日がなければ月末）', () => {
    expect(iso(previousReviewDate('MONTHLY', d('2026-10-31'), isBusinessDay))).toBe('2026-09-30');
    expect(iso(previousReviewDate('MONTHLY', d('2026-01-15'), isBusinessDay))).toBe('2025-12-15');
  });
});

/** 開始日から今日までの確認日。フィーバーチャートの軌跡（確定日から今日まで）に使う */
describe('reviewDatesSince', () => {
  const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
  const isBusinessDay = (date: Date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6;
  const dates = (cycle: 'DAILY' | 'WEEKLY' | 'MONTHLY', start: string, today: string) =>
    reviewDatesSince(cycle, d(start), d(today), isBusinessDay).map((date) => date.toISOString().slice(0, 10));

  it('今日からさかのぼった確認日に、開始日を加えて古い順に返す', () => {
    expect(dates('WEEKLY', '2026-10-20', '2026-11-09')).toEqual(['2026-10-20', '2026-10-26', '2026-11-02', '2026-11-09']);
    expect(dates('MONTHLY', '2026-08-20', '2026-11-09')).toEqual(['2026-08-20', '2026-09-09', '2026-10-09', '2026-11-09']);
  });

  it('開始日が確認日に当たるときは、重ねて返さない', () => {
    expect(dates('WEEKLY', '2026-10-26', '2026-11-09')).toEqual(['2026-10-26', '2026-11-02', '2026-11-09']);
  });

  it('日次は営業日だけをさかのぼり、開始日は休みの日でも含める', () => {
    expect(dates('DAILY', '2026-11-01', '2026-11-04')).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']);
    expect(dates('DAILY', '2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-11-02']);
  });

  it('開始日が今日なら、今日だけを返す', () => {
    expect(dates('WEEKLY', '2026-11-09', '2026-11-09')).toEqual(['2026-11-09']);
  });
});
