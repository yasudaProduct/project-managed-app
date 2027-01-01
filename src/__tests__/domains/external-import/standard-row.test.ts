import { toScheduleStandardRow, toWorkRecordStandardRow } from '@/domains/external-import/standard-row';

describe('standard-row', () => {
  it('スケジュールの標準形式の行に変換する', () => {
    const row = toScheduleStandardRow({
      rowNumber: 2,
      values: { userKey: 'A0012', date: '2027-01-06', startTime: '10:00', endTime: '', title: '定例会議', location: '', description: '' },
      errors: [],
    });

    expect(row).toEqual({
      rowNumber: 2, userKey: 'A0012', date: '2027-01-06', startTime: '10:00', endTime: '', title: '定例会議', location: '', description: '',
    });
  });

  it('作業実績の標準形式の行に変換する（時間は数値）', () => {
    const row = toWorkRecordStandardRow({
      rowNumber: 5,
      values: { userKey: 'A0012', date: '2027-01-06', projectKey: 'PJ-001', taskKey: '', hours: '7.5' },
      errors: [],
    });

    expect(row).toEqual({ rowNumber: 5, userKey: 'A0012', date: '2027-01-06', projectKey: 'PJ-001', taskKey: '', hours: 7.5 });
  });
});
