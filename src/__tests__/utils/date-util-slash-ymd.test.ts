import { utcDateFromSlashYmd } from '@/utils/date-util';

/**
 * 画面の日付入力（YYYY/MM/DD）を、その暦日のUTC深夜0時のDateに変換する。
 * `new Date('2025/05/01')` はブラウザのタイムゾーンで解釈され、JSTでは前日（UTC）にずれるため、その置き換え用。
 */
describe('utcDateFromSlashYmd', () => {
  it('YYYY/MM/DD をその暦日のUTC深夜0時にする', () => {
    expect(utcDateFromSlashYmd('2025/05/01').toISOString()).toBe('2025-05-01T00:00:00.000Z');
  });

  it('月末・閏日も正しく変換する', () => {
    expect(utcDateFromSlashYmd('2024/02/29').toISOString()).toBe('2024-02-29T00:00:00.000Z');
    expect(utcDateFromSlashYmd('2025/12/31').toISOString()).toBe('2025-12-31T00:00:00.000Z');
  });

  it('形式が YYYY/MM/DD でない場合はエラーにする', () => {
    expect(() => utcDateFromSlashYmd('2025-05-01')).toThrow('日付は YYYY/MM/DD 形式で指定してください');
    expect(() => utcDateFromSlashYmd('')).toThrow('日付は YYYY/MM/DD 形式で指定してください');
  });

  it('存在しない日付はエラーにする', () => {
    expect(() => utcDateFromSlashYmd('2025/02/30')).toThrow('存在しない日付です');
    expect(() => utcDateFromSlashYmd('2025/13/01')).toThrow('存在しない日付です');
  });
});
