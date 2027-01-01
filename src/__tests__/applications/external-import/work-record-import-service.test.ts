import { WorkRecordImportService } from '@/applications/external-import/work-record-import-service';
import { taskKeyOf, type IKeyResolver } from '@/applications/external-import/key-resolver';
import type { IWorkRecordRepository } from '@/applications/work-record/iwork-record-repository';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import type { RowError, StandardRecord } from '@/types/external-import';

const record = (rowNumber: number, values: Record<string, string> = {}, errors: RowError[] = []): StandardRecord => ({
  rowNumber,
  values: { userKey: 'M1', date: '2025-09-03', projectKey: 'PROJ-A', taskKey: 'A1-0001', hours: '8', ...values },
  errors,
});

const rowError = (rowNumber: number, field: string, value = 'x'): RowError => ({
  rowNumber, field, fieldLabel: field, column: field, value, message: '読めません',
});

const utc = (date: string) => new Date(`${date}T00:00:00.000Z`);

describe('WorkRecordImportService', () => {
  let workRecordRepository: jest.Mocked<Pick<IWorkRecordRepository, 'countInScope' | 'replaceInScope'>>;
  let keyResolver: jest.Mocked<IKeyResolver>;
  let service: WorkRecordImportService;

  beforeEach(() => {
    workRecordRepository = {
      countInScope: jest.fn().mockResolvedValue(3),
      replaceInScope: jest.fn().mockResolvedValue({ deletedCount: 3, createdCount: 2 }),
    };
    keyResolver = {
      resolveUsers: jest.fn().mockResolvedValue(
        new Map([
          ['M1', { id: 'u1', name: '山田 太郎' }],
          ['M2', { id: 'u2', name: '佐藤 花子' }],
        ])
      ),
      resolveProjects: jest.fn().mockResolvedValue(
        new Map([
          ['PROJ-A', { id: 10, name: 'PROJ-A' }],
          ['PROJ-B', { id: 20, name: 'PROJ-B' }],
        ])
      ),
      resolveTasks: jest.fn().mockResolvedValue(new Map([[taskKeyOf(10, 'A1-0001'), 100]])),
    };
    service = new WorkRecordImportService(workRecordRepository as unknown as IWorkRecordRepository, keyResolver);
  });

  describe('plan', () => {
    it('WBS・利用者・タスクが対応づく行を、作業実績として取り込む', async () => {
      const plan = await service.plan({ records: [record(1), record(2, { date: '2025-09-04', hours: '7.5' })], sourceId: 5, usersMode: 'IN_FILE' });

      expect(plan.workRecords).toEqual([
        { userId: 'u1', wbsId: 10, taskId: 100, date: utc('2025-09-03'), hours: 8 },
        { userId: 'u1', wbsId: 10, taskId: 100, date: utc('2025-09-04'), hours: 7.5 },
      ]);
      expect(plan.summary).toMatchObject({ totalRows: 2, importCount: 2, errorCount: 0, targetUserCount: 1, canExecute: true, blockReason: null });
      expect(keyResolver.resolveProjects).toHaveBeenCalledWith(5, ['PROJ-A']);
      expect(keyResolver.resolveUsers).toHaveBeenCalledWith(5, ['M1']);
      expect(keyResolver.resolveTasks).toHaveBeenCalledWith([{ wbsId: 10, taskKey: 'A1-0001' }]);
    });

    it('WBS に対応しない行は取り込まず、キーごとに行数を示す', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { projectKey: 'NO-WBS' }), record(3, { projectKey: 'NO-WBS' }), record(4, { projectKey: '' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.workRecords).toHaveLength(1);
      expect(plan.summary.workRecord).toMatchObject({
        unmatchedProjects: [{ key: 'NO-WBS', rowCount: 2 }, { key: '', rowCount: 1 }],
        unmatchedProjectRowCount: 3,
      });
      expect(plan.summary.canExecute).toBe(true);
    });

    it('WBS に対応しない行は、利用者が対応づかなくても、値が読めなくても、エラーにしない', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { projectKey: 'NO-WBS', userKey: 'X9', hours: '' }, [rowError(2, 'hours')])],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary).toMatchObject({ errorCount: 0, unmatchedUsers: [], canExecute: true });
    });

    it('WBS に対応する行の利用者が対応づかなければ、取り込めない', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { userKey: 'X9' }), record(3, { userKey: 'X9' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary.unmatchedUsers).toEqual([{ key: 'X9', rowCount: 2 }]);
      expect(plan.summary.unmatchedRowCount).toBe(2);
      expect(plan.summary.canExecute).toBe(false);
      expect(plan.summary.blockReason).toContain('X9');
    });

    it('タスクが見つからない行は、WBS にだけ紐づけ、警告として示す', async () => {
      const plan = await service.plan({
        records: [record(1, { taskKey: 'NO-TASK' }), record(2, { taskKey: '' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.workRecords).toEqual([
        { userId: 'u1', wbsId: 10, taskId: null, date: utc('2025-09-03'), hours: 8 },
        { userId: 'u1', wbsId: 10, taskId: null, date: utc('2025-09-03'), hours: 8 },
      ]);
      // タスクキーが空の行は、もともとタスクを指していないので、警告にしない
      expect(plan.summary.workRecord).toMatchObject({ unmatchedTasks: [{ key: 'PROJ-A / NO-TASK', rowCount: 1 }], unmatchedTaskRowCount: 1 });
      expect(plan.summary.canExecute).toBe(true);
    });

    it('0時間の行は登録しないが、その人と WBS を置き換えの対象にする（実績を0に訂正した月の、古い実績を消すため）', async () => {
      const plan = await service.plan({ records: [record(1, { hours: '0' })], sourceId: 5, usersMode: 'IN_FILE' });

      expect(plan.workRecords).toEqual([]);
      expect(plan.scope).toEqual({ from: utc('2025-09-03'), to: utc('2025-09-03'), userIds: ['u1'], wbsIds: [10] });
      expect(plan.summary.workRecord?.zeroHourRowCount).toBe(1);
      expect(plan.summary.canExecute).toBe(true);
    });

    it('置き換えの対象は、期間 × ファイルに載っている人 × ファイルに載っている WBS', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { userKey: 'M2', projectKey: 'PROJ-B', taskKey: '', date: '2025-09-10' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.scope).toEqual({ from: utc('2025-09-03'), to: utc('2025-09-10'), userIds: ['u1', 'u2'], wbsIds: [10, 20] });
      expect(plan.summary.workRecord?.targetWbsNames).toEqual(['PROJ-A', 'PROJ-B']);
      expect(workRecordRepository.countInScope).toHaveBeenCalledWith(plan.scope);
      expect(plan.summary.deleteCount).toBe(3);
    });

    it('WBS に対応しない行にだけ載っている人も、置き換えの対象にする（案件の実績がなくなった人の、古い実績を消すため）', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { userKey: 'M2', projectKey: 'NO-WBS' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.scope?.userIds).toEqual(['u1', 'u2']);
      expect(plan.scope?.wbsIds).toEqual([10]);
    });

    it('対象者が「全員」なら、人で絞らない', async () => {
      const plan = await service.plan({ records: [record(1)], sourceId: 5, usersMode: 'ALL' });

      expect(plan.scope?.userIds).toBeNull();
    });

    it('対象の WBS を指定すると、その WBS の行だけを取り込み、その行の人だけを置き換えの対象にする', async () => {
      const plan = await service.plan({
        records: [
          record(1),
          record(2, { userKey: 'M2', projectKey: 'PROJ-B' }),
          record(3, { userKey: 'M2', projectKey: 'NO-WBS' }),
        ],
        sourceId: 5,
        usersMode: 'IN_FILE',
        targetWbsIds: [10],
      });

      expect(plan.workRecords.map((workRecord) => workRecord.wbsId)).toEqual([10]);
      expect(plan.scope).toMatchObject({ userIds: ['u1'], wbsIds: [10] });
      expect(plan.summary.workRecord?.outOfTargetRowCount).toBe(1);
    });

    it('期間を指定しなければ、取り込む行の日付の最小〜最大を期間にする', async () => {
      const plan = await service.plan({
        records: [record(1, { date: '2025-09-20' }), record(2, { date: '2025-09-05' }), record(3, { projectKey: 'NO-WBS', date: '2025-01-01' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary.fileDateRange).toEqual({ from: '2025-09-05', to: '2025-09-20' });
      expect(plan.summary.period).toEqual({ from: '2025-09-05', to: '2025-09-20' });
    });

    it('期間の初期値を月単位にすると、先頭の月の初日〜最後の月の末日を期間にする', async () => {
      const plan = await service.plan({
        records: [record(1, { date: '2025-09-20' }), record(2, { date: '2025-11-05' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
        defaultPeriodUnit: 'month',
      });

      expect(plan.summary.period).toEqual({ from: '2025-09-01', to: '2025-11-30' });
      expect(plan.scope).toMatchObject({ from: utc('2025-09-01'), to: utc('2025-11-30') });
    });

    it('期間の外の行は取り込まない', async () => {
      const plan = await service.plan({
        records: [record(1), record(2, { date: '2025-10-01' })],
        sourceId: 5,
        usersMode: 'IN_FILE',
        period: { from: '2025-09-01', to: '2025-09-30' },
      });

      expect(plan.workRecords).toHaveLength(1);
      expect(plan.summary.outOfPeriodCount).toBe(1);
      expect(plan.scope).toMatchObject({ from: utc('2025-09-01'), to: utc('2025-09-30') });
    });

    it('WBS に対応する行に読めない値があれば、取り込めない', async () => {
      const plan = await service.plan({
        records: [
          record(1),
          record(2, { date: '' }, [rowError(2, 'date')]),
          record(3, { hours: '' }, [rowError(3, 'hours')]),
          record(4, { userKey: '' }, [rowError(4, 'userKey', '')]),
        ],
        sourceId: 5,
        usersMode: 'IN_FILE',
      });

      expect(plan.summary.errorCount).toBe(3);
      expect(plan.summary.errors.map((error) => error.field)).toEqual(['date', 'userKey', 'hours']);
      expect(plan.summary.canExecute).toBe(false);
      expect(plan.summary.blockReason).toContain('読めない値のある行が 3 件');
    });

    it('WBS に対応する行が1つもなければ、取り込めない', async () => {
      const plan = await service.plan({ records: [record(1, { projectKey: 'NO-WBS' })], sourceId: 5, usersMode: 'IN_FILE' });

      expect(plan.scope).toBeNull();
      expect(plan.summary).toMatchObject({ canExecute: false, blockReason: '取り込む行がありません', deleteCount: 0 });
      expect(workRecordRepository.countInScope).not.toHaveBeenCalled();
    });

    it('登録する行の先頭を、確認用に返す', async () => {
      const plan = await service.plan({ records: [record(7)], sourceId: 5, usersMode: 'IN_FILE' });

      expect(plan.summary.sampleRows).toEqual([
        { rowNumber: '7', user: '山田 太郎', date: '2025-09-03', wbs: 'PROJ-A', task: 'A1-0001', hours: '8' },
      ]);
      expect(plan.summary.sampleColumns.map((column) => column.key)).toEqual(['user', 'date', 'wbs', 'task', 'hours']);
    });
  });

  describe('execute', () => {
    it('範囲の中の作業実績を、計画の内容で置き換える', async () => {
      const plan = await service.plan({ records: [record(1)], sourceId: 5, usersMode: 'IN_FILE' });

      const result = await service.execute(plan);

      expect(workRecordRepository.replaceInScope).toHaveBeenCalledWith(plan.scope, plan.workRecords);
      expect(result).toEqual({ deletedCount: 3, createdCount: 2 });
    });

    it('取り込めない計画は実行しない', async () => {
      const plan = await service.plan({ records: [record(1, { userKey: 'X9' })], sourceId: 5, usersMode: 'IN_FILE' });

      await expect(service.execute(plan)).rejects.toThrow(ImportRuleError);
      expect(workRecordRepository.replaceInScope).not.toHaveBeenCalled();
    });
  });
});
