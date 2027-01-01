import { ScheduleImportService } from '@/applications/external-import/schedule-import-service';
import type { IKeyResolver } from '@/applications/external-import/key-resolver';
import type { IUserScheduleRepository } from '@/applications/calendar/iuser-schedule-repository';
import type { RowError, StandardRecord } from '@/types/external-import';

const record = (rowNumber: number, values: Record<string, string> = {}, errors: RowError[] = []): StandardRecord => ({
  rowNumber,
  values: { userKey: 'A0012', date: '2027-01-06', startTime: '10:00', endTime: '11:00', title: '定例会議', location: '', description: '', ...values },
  errors,
});

const rowError = (rowNumber: number, field: string, value = 'x'): RowError => ({
  rowNumber, field, fieldLabel: field, column: field, value, message: '読めません',
});

describe('ScheduleImportService', () => {
  let userScheduleRepository: jest.Mocked<Pick<IUserScheduleRepository, 'countInScope' | 'replaceInScope'>>;
  let keyResolver: jest.Mocked<IKeyResolver>;
  let service: ScheduleImportService;

  beforeEach(() => {
    userScheduleRepository = {
      countInScope: jest.fn().mockResolvedValue(4),
      replaceInScope: jest.fn().mockResolvedValue({ deletedCount: 4, createdCount: 2 }),
    };
    keyResolver = {
      resolveUsers: jest.fn().mockResolvedValue(
        new Map([
          ['A0012', { id: 'A0012', name: '山田 太郎' }],
          ['A0034', { id: 'A0034', name: '佐藤 花子' }],
        ])
      ),
      resolveProjects: jest.fn(),
      resolveTasks: jest.fn(),
    };
    service = new ScheduleImportService(userScheduleRepository as unknown as IUserScheduleRepository, keyResolver);
  });

  describe('plan', () => {
    it('利用者が対応づく行を、予定として取り込む', async () => {
      const plan = await service.plan({
        records: [record(2), record(3, { userKey: 'A0034', date: '2027-01-08', startTime: '', endTime: '', title: '休暇' })],
        sourceId: 1,
        usersMode: 'IN_FILE',
      });

      expect(plan.schedules).toEqual([
        { userId: 'A0012', date: new Date('2027-01-06T00:00:00.000Z'), startTime: '10:00', endTime: '11:00', title: '定例会議', location: '', description: '' },
        { userId: 'A0034', date: new Date('2027-01-08T00:00:00.000Z'), startTime: '', endTime: '', title: '休暇', location: '', description: '' },
      ]);
      expect(plan.summary).toMatchObject({ totalRows: 2, importCount: 2, errorCount: 0, canExecute: true, blockReason: null });
      expect(keyResolver.resolveUsers).toHaveBeenCalledWith(1, ['A0012', 'A0034']);
    });

    it('期間を指定しなければ、ファイルの中の日付の最小〜最大を期間にする', async () => {
      const plan = await service.plan({
        records: [record(2, { date: '2027-01-08' }), record(3, { date: '2027-01-06' })],
        sourceId: null,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary.fileDateRange).toEqual({ from: '2027-01-06', to: '2027-01-08' });
      expect(plan.summary.period).toEqual({ from: '2027-01-06', to: '2027-01-08' });
    });

    it('利用者が対応づかない行は取り込まず、キーごとの行数を返す（読めない値があってもエラーにしない）', async () => {
      const plan = await service.plan({
        records: [
          record(2),
          record(3, { userKey: 'Z9999' }),
          record(4, { userKey: 'Z9999', startTime: '' }, [rowError(4, 'startTime', '午前')]),
          record(5, { userKey: 'Y0001' }),
        ],
        sourceId: null,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary.importCount).toBe(1);
      expect(plan.summary.unmatchedUsers).toEqual([{ key: 'Z9999', rowCount: 2 }, { key: 'Y0001', rowCount: 1 }]);
      expect(plan.summary.unmatchedRowCount).toBe(3);
      expect(plan.summary.errorCount).toBe(0);
      expect(plan.summary.canExecute).toBe(true);
    });

    it('利用者キーが空の行は、エラーにする', async () => {
      const error = rowError(3, 'userKey', '');
      const plan = await service.plan({ records: [record(2), record(3, { userKey: '' }, [error])], sourceId: null, usersMode: 'IN_FILE' });

      expect(plan.summary.errors).toEqual([error]);
      expect(plan.summary.canExecute).toBe(false);
      expect(plan.summary.blockReason).toBe('読めない値のある行が 1 件あります。ファイルかマッピングを直してください');
    });

    it('利用者が対応づく行に読めない値があれば、エラーにして取り込めなくする', async () => {
      const error = rowError(3, 'startTime', '午前');
      const plan = await service.plan({ records: [record(2), record(3, { startTime: '' }, [error])], sourceId: null, usersMode: 'IN_FILE' });

      expect(plan.summary.errors).toEqual([error]);
      expect(plan.summary.errorCount).toBe(1);
      expect(plan.summary.importCount).toBe(1);
      expect(plan.summary.canExecute).toBe(false);
    });

    it('期間の外の日付の行は取り込まず、件数を返す', async () => {
      const plan = await service.plan({
        records: [
          record(2, { date: '2027-01-05' }),
          record(3, { date: '2027-01-06' }),
          record(4, { date: '2027-01-07' }),
          record(5, { date: '2027-01-08', startTime: '' }, [rowError(5, 'startTime', '午前')]),
        ],
        sourceId: null,
        usersMode: 'IN_FILE',
        period: { from: '2027-01-06', to: '2027-01-07' },
      });

      expect(plan.schedules.map((s) => s.date.toISOString().slice(0, 10))).toEqual(['2027-01-06', '2027-01-07']);
      expect(plan.summary.outOfPeriodCount).toBe(2);
      expect(plan.summary.errorCount).toBe(0);
      // 期間を変える目安として、ファイルの日付の範囲は期間に関係なく返す
      expect(plan.summary.fileDateRange).toEqual({ from: '2027-01-05', to: '2027-01-08' });
    });

    it('「ファイルに載っている人だけ」では、ファイルの利用者だけを置き換えの対象にする', async () => {
      const plan = await service.plan({
        records: [record(2), record(3, { userKey: 'Z9999' })],
        sourceId: null,
        usersMode: 'IN_FILE',
      });

      expect(plan.scopeUserIds).toEqual(['A0012']);
      expect(plan.summary.targetUserCount).toBe(1);
      expect(userScheduleRepository.countInScope).toHaveBeenCalledWith({
        from: new Date('2027-01-06T00:00:00.000Z'), to: new Date('2027-01-06T00:00:00.000Z'), userIds: ['A0012'],
      });
      expect(plan.summary.deleteCount).toBe(4);
    });

    it('「全員」では、利用者を絞らずに置き換えの対象にする', async () => {
      const plan = await service.plan({ records: [record(2)], sourceId: null, usersMode: 'ALL' });

      expect(plan.scopeUserIds).toBeNull();
      expect(userScheduleRepository.countInScope).toHaveBeenCalledWith({
        from: new Date('2027-01-06T00:00:00.000Z'), to: new Date('2027-01-06T00:00:00.000Z'), userIds: null,
      });
    });

    it('取り込む行が1件もなければ、取り込めない', async () => {
      const plan = await service.plan({ records: [record(2, { userKey: 'Z9999' })], sourceId: null, usersMode: 'IN_FILE' });

      expect(plan.summary.period).toBeNull();
      expect(plan.summary.canExecute).toBe(false);
      expect(plan.summary.blockReason).toBe('取り込む行がありません');
      expect(userScheduleRepository.countInScope).not.toHaveBeenCalled();
    });

    it('プレビュー用に、取り込む行の先頭を利用者の名前つきで返す', async () => {
      const plan = await service.plan({ records: [record(2)], sourceId: null, usersMode: 'IN_FILE' });

      expect(plan.summary.sampleColumns.map((c) => c.label)).toEqual(['行', '利用者', '日付', '開始時刻', '終了時刻', '件名', '場所']);
      expect(plan.summary.sampleRows).toEqual([
        { rowNumber: '2', user: '山田 太郎', date: '2027-01-06', startTime: '10:00', endTime: '11:00', title: '定例会議', location: '' },
      ]);
    });

    it('期間が不正なら例外にする', async () => {
      await expect(
        service.plan({ records: [record(2)], sourceId: null, usersMode: 'IN_FILE', period: { from: '2027-01-09', to: '2027-01-08' } })
      ).rejects.toThrow('期間の開始日は終了日以前にしてください');
    });
  });

  describe('execute', () => {
    it('範囲の中の予定を、取り込む予定で置き換える', async () => {
      const plan = await service.plan({ records: [record(2), record(3, { date: '2027-01-08' })], sourceId: null, usersMode: 'IN_FILE' });

      const result = await service.execute(plan);

      expect(userScheduleRepository.replaceInScope).toHaveBeenCalledWith(
        { from: new Date('2027-01-06T00:00:00.000Z'), to: new Date('2027-01-08T00:00:00.000Z'), userIds: ['A0012'] },
        plan.schedules
      );
      expect(result).toEqual({ deletedCount: 4, createdCount: 2 });
    });

    it('取り込めない計画は実行しない', async () => {
      const plan = await service.plan({
        records: [record(2, { startTime: '' }, [rowError(2, 'startTime', '午前')])],
        sourceId: null,
        usersMode: 'IN_FILE',
      });

      await expect(service.execute(plan)).rejects.toThrow('読めない値のある行が 1 件あります');
      expect(userScheduleRepository.replaceInScope).not.toHaveBeenCalled();
    });
  });
});
