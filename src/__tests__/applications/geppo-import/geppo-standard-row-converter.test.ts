import { convertGeppoToStandardRecords } from '@/applications/geppo-import/geppo-standard-row-converter';
import type { Geppo } from '@/domains/geppo/types';

/** 全31日を0で初期化した geppo 行を作る */
const makeGeppo = (overrides: Partial<Geppo>): Geppo => {
  const days = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`day${String(i + 1).padStart(2, '0')}`, 0]));
  return { MEMBER_ID: 'member-1', GEPPO_YYYYMM: '202509', ROW_NO: 1, PROJECT_ID: 'PROJ-A', WBS_NO: 'A1-0001', ...days, ...overrides } as Geppo;
};

describe('convertGeppoToStandardRecords', () => {
  it('月報の1行（1か月分の横持ち）を、作業時間のある日ごとの標準形式の行に展開する', () => {
    const { records, errors } = convertGeppoToStandardRecords([makeGeppo({ day01: 8, day15: 7.5 })]);

    expect(records).toEqual([
      { rowNumber: 1, values: { userKey: 'member-1', date: '2025-09-01', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '8' }, errors: [] },
      { rowNumber: 1, values: { userKey: 'member-1', date: '2025-09-15', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '7.5' }, errors: [] },
    ]);
    expect(errors).toEqual([]);
  });

  it('行番号は、月報の行の並び順にする', () => {
    const { records } = convertGeppoToStandardRecords([makeGeppo({ day01: 1 }), makeGeppo({ MEMBER_ID: 'member-2', day02: 2 })]);

    expect(records.map((record) => [record.rowNumber, record.values.userKey])).toEqual([[1, 'member-1'], [2, 'member-2']]);
  });

  it('PROJECT_ID・WBS_NO のない行は、キーを空にする', () => {
    const { records } = convertGeppoToStandardRecords([makeGeppo({ PROJECT_ID: undefined, WBS_NO: undefined, day01: 1 })]);

    expect(records[0].values).toMatchObject({ projectKey: '', taskKey: '' });
  });

  it('全日0時間の行は、その月の初日の0時間の行にする（その人と WBS を置き換えの対象に残すため）', () => {
    const { records, errors } = convertGeppoToStandardRecords([makeGeppo({})]);

    expect(records).toEqual([
      { rowNumber: 1, values: { userKey: 'member-1', date: '2025-09-01', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '0' }, errors: [] },
    ]);
    expect(errors).toEqual([]);
  });

  it('30日までの月の31日は、行にせず、エラーとして数える（翌月1日の実績にしない）', () => {
    const { records, errors } = convertGeppoToStandardRecords([makeGeppo({ GEPPO_YYYYMM: '202511', day30: 4, day31: 5 })]);

    expect(records.map((record) => record.values.date)).toEqual(['2025-11-30']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ memberId: 'member-1', projectId: 'PROJ-A', errorType: 'INVALID_DATA' });
    expect(errors[0].message).toContain('202511に存在しない日（31日）');
    expect(errors[0].date.toISOString()).toBe('2025-11-30T00:00:00.000Z');
  });

  it('存在しない日にしか作業時間がない行も、0時間の行を残す', () => {
    const { records, errors } = convertGeppoToStandardRecords([makeGeppo({ GEPPO_YYYYMM: '202511', day31: 5 })]);

    expect(records.map((record) => [record.values.date, record.values.hours])).toEqual([['2025-11-01', '0']]);
    expect(errors).toHaveLength(1);
  });

  it('2月29日は、うるう年だけ行にする', () => {
    const leap = convertGeppoToStandardRecords([makeGeppo({ GEPPO_YYYYMM: '202402', day29: 3 })]);
    const nonLeap = convertGeppoToStandardRecords([makeGeppo({ GEPPO_YYYYMM: '202502', day29: 3 })]);

    expect(leap.records.map((record) => record.values.date)).toEqual(['2024-02-29']);
    expect(leap.errors).toHaveLength(0);
    expect(nonLeap.records.map((record) => record.values.hours)).toEqual(['0']);
    expect(nonLeap.errors).toHaveLength(1);
  });
});
