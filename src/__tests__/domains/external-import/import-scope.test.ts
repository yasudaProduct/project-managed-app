import { dateRangeOf, ImportScope } from '@/domains/external-import/import-scope';

describe('ImportScope', () => {
  it('期間の両端を含む', () => {
    const scope = ImportScope.create({ from: '2027-01-06', to: '2027-01-08', usersMode: 'IN_FILE' });
    expect(scope.containsDate('2027-01-05')).toBe(false);
    expect(scope.containsDate('2027-01-06')).toBe(true);
    expect(scope.containsDate('2027-01-08')).toBe(true);
    expect(scope.containsDate('2027-01-09')).toBe(false);
  });

  it('期間の両端を、UTCの0時のDateで返す', () => {
    const scope = ImportScope.create({ from: '2027-01-06', to: '2027-01-08', usersMode: 'ALL' });
    expect(scope.fromDate.toISOString()).toBe('2027-01-06T00:00:00.000Z');
    expect(scope.toDate.toISOString()).toBe('2027-01-08T00:00:00.000Z');
  });

  it('開始日と終了日が同じ期間を作れる', () => {
    const scope = ImportScope.create({ from: '2027-01-06', to: '2027-01-06', usersMode: 'IN_FILE' });
    expect(scope.containsDate('2027-01-06')).toBe(true);
  });

  it('開始日が終了日より後なら作れない', () => {
    expect(() => ImportScope.create({ from: '2027-01-09', to: '2027-01-08', usersMode: 'IN_FILE' })).toThrow(
      '期間の開始日は終了日以前にしてください'
    );
  });

  it.each(['2027/01/06', '2027-02-30', ''])('日付「%s」では作れない', (value) => {
    expect(() => ImportScope.create({ from: value, to: '2027-12-31', usersMode: 'IN_FILE' })).toThrow(
      '期間は YYYY-MM-DD 形式の実在する日付で指定してください'
    );
  });

  describe('dateRangeOf', () => {
    it('日付の最小と最大を返す', () => {
      expect(dateRangeOf(['2027-01-08', '2027-01-06', '2027-01-07'])).toEqual({ from: '2027-01-06', to: '2027-01-08' });
    });

    it('日付がなければ null を返す', () => {
      expect(dateRangeOf([])).toBeNull();
    });
  });
});
