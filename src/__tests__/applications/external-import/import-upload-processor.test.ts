import { ImportUploadProcessor } from '@/applications/external-import/import-upload-processor';
import type { IImportUploadRepository } from '@/applications/external-import/iimport-upload-repository';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { ITabularFileParser } from '@/applications/external-import/itabular-file-parser';
import type { IScheduleImportService, ScheduleImportPlan } from '@/applications/external-import/schedule-import-service';
import type { ImportPlanSummary, MappingDefinition, TabularData } from '@/types/external-import';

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

describe('ImportUploadProcessor', () => {
  let uploadRepository: jest.Mocked<IImportUploadRepository>;
  let sourceRepository: jest.Mocked<Pick<IImportSourceRepository, 'findById' | 'findMappingDefinition'>>;
  let parser: jest.Mocked<ITabularFileParser>;
  let scheduleImportService: jest.Mocked<IScheduleImportService>;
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
    processor = new ImportUploadProcessor(
      uploadRepository,
      sourceRepository as unknown as IImportSourceRepository,
      parser,
      scheduleImportService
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
});
