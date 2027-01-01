import { ImportUploadProcessor } from '@/applications/external-import/import-upload-processor';
import type { IImportUploadRepository } from '@/applications/external-import/iimport-upload-repository';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { ITabularFileParser } from '@/applications/external-import/itabular-file-parser';
import type { IScheduleImportService, ScheduleImportPlan } from '@/applications/external-import/schedule-import-service';
import type { IWorkRecordImportService, WorkRecordImportPlan } from '@/applications/external-import/work-record-import-service';
import type { ImportPlanSummary, MappingDefinition, TabularData, WorkRecordPlanDetail } from '@/types/external-import';

const definition: MappingDefinition = {
  readOptions: { delimiter: 'tab', encoding: 'sjis', headerRow: 1 },
  scopeUsers: 'ALL',
  columns: {
    userKey: { kind: 'column', column: '個人ｺｰﾄﾞ' },
    date: { kind: 'column', column: '年月日', format: 'ymd_slash_dt' },
    title: { kind: 'column', column: 'ﾀｲﾄﾙ' },
  },
};

const table: TabularData = {
  columns: ['個人ｺｰﾄﾞ', '年月日', 'ﾀｲﾄﾙ'],
  rows: [['A0012', '2027/01/06 00:00:00', '定例会議']],
  lineNumbers: [2],
};

const summary = (overrides: Partial<ImportPlanSummary> = {}): ImportPlanSummary => ({
  totalRows: 1,
  fileDateRange: { from: '2027-01-06', to: '2027-01-06' },
  period: { from: '2027-01-06', to: '2027-01-06' },
  usersMode: 'ALL',
  targetUserCount: 1,
  importCount: 1,
  deleteCount: 0,
  outOfPeriodCount: 0,
  unmatchedUsers: [],
  unmatchedRowCount: 0,
  errors: [],
  errorCount: 0,
  sampleColumns: [],
  sampleRows: [],
  canExecute: true,
  blockReason: null,
  ...overrides,
});

const plan = (overrides: Partial<ImportPlanSummary> = {}): ScheduleImportPlan => ({
  summary: summary(overrides),
  scopeUserIds: null,
  schedules: [{ userId: 'A0012', date: new Date('2027-01-06T00:00:00.000Z'), startTime: '', endTime: '', title: '定例会議', location: '', description: '' }],
});

const workRecordDetail: WorkRecordPlanDetail = {
  targetWbsNames: ['基幹刷新2027'],
  unmatchedProjects: [{ key: '社内業務', rowCount: 2 }],
  unmatchedProjectRowCount: 2,
  outOfTargetRowCount: 0,
  unmatchedTasks: [{ key: '基幹刷新2027 / T-99', rowCount: 1 }],
  unmatchedTaskRowCount: 1,
  zeroHourRowCount: 0,
};

const workRecordPlan = (overrides: Partial<ImportPlanSummary> = {}): WorkRecordImportPlan => ({
  summary: summary({ usersMode: 'IN_FILE', workRecord: workRecordDetail, ...overrides }),
  scope: { from: new Date('2027-01-06T00:00:00.000Z'), to: new Date('2027-01-06T00:00:00.000Z'), userIds: ['A0012'], wbsIds: [10] },
  workRecords: [{ userId: 'A0012', wbsId: 10, taskId: null, date: new Date('2027-01-06T00:00:00.000Z'), hours: 7.5 }],
});

describe('ImportUploadProcessor', () => {
  let uploadRepository: jest.Mocked<IImportUploadRepository>;
  let sourceRepository: jest.Mocked<Pick<IImportSourceRepository, 'findById' | 'findMappingDefinition'>>;
  let parser: jest.Mocked<ITabularFileParser>;
  let scheduleImportService: jest.Mocked<IScheduleImportService>;
  let workRecordImportService: jest.Mocked<IWorkRecordImportService>;
  let processor: ImportUploadProcessor;

  const content = new Uint8Array([1, 2, 3]);

  beforeEach(() => {
    uploadRepository = {
      create: jest.fn(),
      findById: jest.fn().mockResolvedValue({
        id: 'up1', target: 'SCHEDULE', sourceId: 7, fileName: 'userSchedule.txt', content, contentHash: 'h', createdBy: 'u1',
        createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: null,
      }),
      markConsumed: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn(),
      deleteUnconsumedBefore: jest.fn(),
    };
    sourceRepository = {
      findById: jest.fn().mockResolvedValue({ id: 7, name: 'グループウェア', description: null }),
      findMappingDefinition: jest.fn().mockResolvedValue(definition),
    };
    parser = { parse: jest.fn().mockReturnValue(table), detectReadOptions: jest.fn() };
    scheduleImportService = {
      plan: jest.fn().mockImplementation(async () => plan()),
      execute: jest.fn().mockResolvedValue({ deletedCount: 3, createdCount: 1 }),
    };
    workRecordImportService = {
      plan: jest.fn().mockImplementation(async () => workRecordPlan()),
      execute: jest.fn().mockResolvedValue({ deletedCount: 5, createdCount: 1 }),
    };
    processor = new ImportUploadProcessor(
      uploadRepository,
      sourceRepository as unknown as IImportSourceRepository,
      parser,
      scheduleImportService,
      workRecordImportService
    );
  });

  describe('preview', () => {
    it('送信元のマッピングでファイルを読み、標準形式の行にして取り込みの計画を立てる', async () => {
      const preview = await processor.preview('up1', { from: '2027-01-06', to: '2027-01-06' });

      expect(sourceRepository.findMappingDefinition).toHaveBeenCalledWith(7, 'SCHEDULE');
      expect(parser.parse).toHaveBeenCalledWith(content, definition.readOptions);
      expect(scheduleImportService.plan).toHaveBeenCalledWith({
        records: [
          { rowNumber: 2, values: { userKey: 'A0012', date: '2027-01-06', startTime: '', endTime: '', title: '定例会議', location: '', description: '' }, errors: [] },
        ],
        sourceId: 7,
        usersMode: 'ALL',
        period: { from: '2027-01-06', to: '2027-01-06' },
      });
      expect(preview).toMatchObject({
        uploadId: 'up1', target: 'SCHEDULE', sourceId: 7, sourceName: 'グループウェア', fileName: 'userSchedule.txt', importCount: 1, canExecute: true,
      });
      expect(preview.digest).toMatch(/^[0-9a-f]{64}$/);
    });

    it('送信元を指定しないファイルは、標準形式どおりとして読む', async () => {
      uploadRepository.findById.mockResolvedValue({
        id: 'up2', target: 'SCHEDULE', sourceId: null, fileName: 'schedule.csv', content, contentHash: 'h', createdBy: null,
        createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: null,
      });
      parser.parse.mockReturnValue({ columns: ['userKey', 'date'], rows: [['A0012', '2027-01-06']] });

      const preview = await processor.preview('up2');

      expect(parser.parse).toHaveBeenCalledWith(content, { delimiter: 'comma', encoding: 'utf8', headerRow: 1 });
      expect(sourceRepository.findMappingDefinition).not.toHaveBeenCalled();
      expect(preview.sourceName).toBe('標準形式どおり');
      expect(scheduleImportService.plan).toHaveBeenCalledWith(expect.objectContaining({ sourceId: null, usersMode: 'IN_FILE', period: undefined }));
    });

    it('計画が同じならダイジェストも同じで、計画が変わればダイジェストも変わる', async () => {
      const first = await processor.preview('up1');
      const second = await processor.preview('up1');
      scheduleImportService.plan.mockResolvedValue(plan({ deleteCount: 9 }));
      const third = await processor.preview('up1');

      expect(second.digest).toBe(first.digest);
      expect(third.digest).not.toBe(first.digest);
    });

    it('受け取ったデータがなければ例外にする', async () => {
      uploadRepository.findById.mockResolvedValue(null);

      await expect(processor.preview('none')).rejects.toThrow('受け取ったファイルが見つかりません');
    });

    it('取り込み済みのデータは、もう一度取り込めない', async () => {
      uploadRepository.findById.mockResolvedValue({
        id: 'up1', target: 'SCHEDULE', sourceId: 7, fileName: 'a.txt', content: null, contentHash: 'h', createdBy: null,
        createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: new Date('2027-01-02T00:00:00.000Z'),
      });

      await expect(processor.preview('up1')).rejects.toThrow('このファイルは取り込み済みです');
    });

    it('送信元にこの対象のマッピングがなければ例外にする', async () => {
      sourceRepository.findMappingDefinition.mockResolvedValue(null);

      await expect(processor.preview('up1')).rejects.toThrow('送信元「グループウェア」には、スケジュールのマッピングがありません');
    });
  });

  describe('execute', () => {
    it('プレビューと同じ計画なら書き込み、受け取ったデータの内容を消す', async () => {
      const preview = await processor.preview('up1');

      const result = await processor.execute('up1', { from: '2027-01-06', to: '2027-01-06' }, preview.digest);

      expect(scheduleImportService.execute).toHaveBeenCalledTimes(1);
      expect(uploadRepository.markConsumed).toHaveBeenCalledWith('up1');
      expect(result).toMatchObject({
        target: 'SCHEDULE', sourceName: 'グループウェア', fileName: 'userSchedule.txt',
        period: { from: '2027-01-06', to: '2027-01-06' }, totalRows: 1, deletedCount: 3, createdCount: 1, mapping: definition,
      });
    });

    it('プレビューの後に計画が変わっていたら、書き込まない', async () => {
      const preview = await processor.preview('up1');
      scheduleImportService.plan.mockResolvedValue(plan({ importCount: 2 }));

      await expect(processor.execute('up1', { from: '2027-01-06', to: '2027-01-06' }, preview.digest)).rejects.toThrow(
        'プレビューの後に、データか設定が変わりました。プレビューからやり直してください'
      );
      expect(scheduleImportService.execute).not.toHaveBeenCalled();
      expect(uploadRepository.markConsumed).not.toHaveBeenCalled();
    });

    it('ダイジェストを指定しなければ、検証に通った計画をそのまま書き込む（API 用）', async () => {
      await processor.execute('up1', { from: '2027-01-06', to: '2027-01-06' });

      expect(scheduleImportService.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('作業実績のファイル', () => {
    beforeEach(() => {
      uploadRepository.findById.mockResolvedValue({
        id: 'up3', target: 'WORK_RECORD', sourceId: null, fileName: 'work.csv', content, contentHash: 'h', createdBy: 'u1',
        createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: null,
      });
      parser.parse.mockReturnValue({
        columns: ['userKey', 'date', 'projectKey', 'taskKey', 'hours'],
        rows: [['A0012', '2027-01-06', '基幹刷新2027', 'T-1', '7.5']],
        lineNumbers: [2],
      });
    });

    it('標準形式の行にして、作業実績の取り込みの計画を立てる', async () => {
      const preview = await processor.preview('up3', { from: '2027-01-06', to: '2027-01-06' });

      expect(workRecordImportService.plan).toHaveBeenCalledWith({
        records: [
          { rowNumber: 2, values: { userKey: 'A0012', date: '2027-01-06', projectKey: '基幹刷新2027', taskKey: 'T-1', hours: '7.5' }, errors: [] },
        ],
        sourceId: null,
        usersMode: 'IN_FILE',
        period: { from: '2027-01-06', to: '2027-01-06' },
      });
      expect(scheduleImportService.plan).not.toHaveBeenCalled();
      expect(preview).toMatchObject({ uploadId: 'up3', target: 'WORK_RECORD', sourceName: '標準形式どおり', workRecord: workRecordDetail });
    });

    it('送信元のマッピングは、作業実績のものを使う', async () => {
      uploadRepository.findById.mockResolvedValue({
        id: 'up3', target: 'WORK_RECORD', sourceId: 7, fileName: 'work.csv', content, contentHash: 'h', createdBy: 'u1',
        createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: null,
      });
      sourceRepository.findMappingDefinition.mockResolvedValue({
        readOptions: { delimiter: 'comma', encoding: 'utf8', headerRow: 1 },
        scopeUsers: 'ALL',
        columns: {
          userKey: { kind: 'column', column: 'userKey' },
          date: { kind: 'column', column: 'date', format: 'ymd_hyphen' },
          projectKey: { kind: 'constant', value: 'PJ-1' },
          hours: { kind: 'column', column: 'hours', format: 'hour' },
        },
      });

      await processor.preview('up3');

      expect(sourceRepository.findMappingDefinition).toHaveBeenCalledWith(7, 'WORK_RECORD');
      expect(workRecordImportService.plan).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: 7,
          usersMode: 'ALL',
          records: [expect.objectContaining({ values: { userKey: 'A0012', date: '2027-01-06', projectKey: 'PJ-1', taskKey: '', hours: '7.5' } })],
        })
      );
    });

    it('書き込む内容か置き換える範囲が変われば、ダイジェストも変わる', async () => {
      const first = await processor.preview('up3');
      workRecordImportService.plan.mockResolvedValue({ ...workRecordPlan(), scope: { ...workRecordPlan().scope!, wbsIds: [10, 20] } });
      const second = await processor.preview('up3');
      workRecordImportService.plan.mockResolvedValue({ ...workRecordPlan(), workRecords: [{ ...workRecordPlan().workRecords[0], hours: 8 }] });
      const third = await processor.preview('up3');

      expect(new Set([first.digest, second.digest, third.digest]).size).toBe(3);
    });

    it('取り込むと、範囲を置き換え、WBS に対応しなかった行などの内訳を結果に残す', async () => {
      const preview = await processor.preview('up3');

      const result = await processor.execute('up3', { from: '2027-01-06', to: '2027-01-06' }, preview.digest);

      expect(workRecordImportService.execute).toHaveBeenCalledTimes(1);
      expect(scheduleImportService.execute).not.toHaveBeenCalled();
      expect(uploadRepository.markConsumed).toHaveBeenCalledWith('up3');
      expect(result).toMatchObject({
        target: 'WORK_RECORD', fileName: 'work.csv', deletedCount: 5, createdCount: 1, workRecord: workRecordDetail,
      });
    });
  });
});
