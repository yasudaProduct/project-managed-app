import { detectFormat, parseValue, VALUE_FORMATS } from '@/domains/external-import/value-format';

describe('value-format', () => {
  describe('parseValue（日付）', () => {
    it.each([
      ['ymd_hyphen', '2027-01-06', '2027-01-06'],
      ['ymd_hyphen', '2027-1-6', '2027-01-06'],
      ['ymd_slash', '2027/01/06', '2027-01-06'],
      ['ymd_compact', '20270106', '2027-01-06'],
      ['ymd_slash_dt', '2027/01/06 00:00:00', '2027-01-06'],
      ['ymd_slash_dt', '2027/1/6 9:30', '2027-01-06'],
      ['ymd_hyphen_dt', '2027-01-06T10:00:00', '2027-01-06'],
      ['ymd_hyphen_dt', '2027-01-06 10:00', '2027-01-06'],
    ])('%s: %s → %s', (format, raw, expected) => {
      expect(parseValue('date', raw, format)).toBe(expected);
    });

    it('前後の空白は無視する', () => {
      expect(parseValue('date', ' 2027/01/06 ', 'ymd_slash')).toBe('2027-01-06');
    });

    it('書式が合わない値は読めない', () => {
      expect(parseValue('date', '2027/01/06', 'ymd_compact')).toBeNull();
      expect(parseValue('date', '午前', 'ymd_slash')).toBeNull();
    });

    it.each(['2027/02/29', '2027/13/01', '2027/04/31', '2027/00/10'])('存在しない日付 %s は読めない', (raw) => {
      expect(parseValue('date', raw, 'ymd_slash')).toBeNull();
    });

    it('閏年の2月29日は読める', () => {
      expect(parseValue('date', '2028/02/29', 'ymd_slash')).toBe('2028-02-29');
    });
  });

  describe('parseValue（時刻）', () => {
    it.each([
      ['hm_colon', '9:30', '09:30'],
      ['hm_colon', '09:30', '09:30'],
      ['hm_colon', '13:05:00', '13:05'],
      ['hm_compact', '0930', '09:30'],
    ])('%s: %s → %s', (format, raw, expected) => {
      expect(parseValue('time', raw, format)).toBe(expected);
    });

    it.each(['24:00', '12:60', '午前', '930'])('%s は読めない', (raw) => {
      expect(parseValue('time', raw, 'hm_colon')).toBeNull();
    });
  });

  describe('parseValue（作業時間）', () => {
    it('時間はそのまま読む', () => {
      expect(parseValue('hours', '7.5', 'hour')).toBe('7.5');
    });

    it('分は時間に直す', () => {
      expect(parseValue('hours', '450', 'minute')).toBe('7.5');
      expect(parseValue('hours', '90', 'minute')).toBe('1.5');
    });

    it('桁区切りのカンマを読む', () => {
      expect(parseValue('hours', '1,200', 'minute')).toBe('20');
    });

    it('0 は読める（書き込むかどうかは取り込み側で決める）', () => {
      expect(parseValue('hours', '0', 'hour')).toBe('0');
    });

    it.each(['-', '-1', 'abc', ''])('「%s」は読めない', (raw) => {
      expect(parseValue('hours', raw, 'hour')).toBeNull();
    });
  });

  describe('parseValue（文字）', () => {
    it('前後の空白を除いて返す', () => {
      expect(parseValue('text', ' A0012 ')).toBe('A0012');
    });
  });

  it('知らない書式は読めない', () => {
    expect(parseValue('date', '2027-01-06', 'unknown')).toBeNull();
  });

  describe('detectFormat', () => {
    it('見本の値を最も多く読める日付の書式を選ぶ', () => {
      expect(detectFormat('date', ['2027/01/06 00:00:00', '2027/01/07 00:00:00'])).toBe('ymd_slash_dt');
      expect(detectFormat('date', ['20270106', '2027/1/7', '20270107'])).toBe('ymd_compact');
      expect(detectFormat('date', ['2027-01-06'])).toBe('ymd_hyphen');
    });

    it('空の値は数えない', () => {
      expect(detectFormat('date', ['', '2027/01/06', ''])).toBe('ymd_slash');
    });

    it('時刻の書式を選ぶ', () => {
      expect(detectFormat('time', ['10:00', '午前', '9:30'])).toBe('hm_colon');
      expect(detectFormat('time', ['0930', '1000'])).toBe('hm_compact');
    });

    it('作業時間は、列名に「分」があれば分、なければ時間にする', () => {
      expect(detectFormat('hours', ['240', '90'], '作業時間(分)')).toBe('minute');
      expect(detectFormat('hours', ['7.5'], '作業時間')).toBe('hour');
    });

    it('読める値がなければ、先頭の書式にする', () => {
      expect(detectFormat('date', [])).toBe(VALUE_FORMATS.date[0].id);
    });
  });
});
