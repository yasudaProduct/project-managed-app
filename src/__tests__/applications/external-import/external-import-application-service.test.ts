import { ExternalImportApplicationService } from '@/applications/external-import/external-import-application-service';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { IImportUploadRepository } from '@/applications/external-import/iimport-upload-repository';
import type { IImportUploadProcessor } from '@/applications/external-import/import-upload-processor';
import type { IImportJobApplicationService } from '@/applications/import-job/import-job-application-service';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import type { ImportUpload } from '@/domains/external-import/import-upload';
import type { ImportPreviewDto } from '@/types/external-import';

const period = { from: '2027-01-06', to: '2027-01-08' };
const digest = 'a'.repeat(64);

const preview = (overrides: Partial<ImportPreviewDto> = {}): ImportPreviewDto => ({
  uploadId: 'up1', target: 'SCHEDULE', sourceId: 7, sourceName: 'グループウェア', fileName: 'userSchedule.txt', digest,
  totalRows: 3, fileDateRange: period, period, usersMode: 'IN_FILE', targetUserCount: 1, importCount: 3, deleteCount: 2,
  outOfPeriodCount: 0, unmatchedUsers: [], unmatchedRowCount: 0, errors: [], errorCount: 0, sampleColumns: [], sampleRows: [],
  canExecute: true, blockReason: null,
  ...overrides,
});

const upload = (overrides: Partial<ImportUpload> = {}): ImportUpload => ({
  id: 'up1', target: 'SCHEDULE', sourceId: 7, fileName: 'userSchedule.txt', content: new Uint8Array([1]), contentHash: 'h',
  createdBy: 'u1', createdAt: new Date('2027-01-01T00:00:00.000Z'), consumedAt: null,
  ...overrides,
});

describe('ExternalImportApplicationService', () => {
  let sourceRepository: jest.Mocked<IImportSourceRepository>;
  let uploadRepository: jest.Mocked<IImportUploadRepository>;
  let processor: jest.Mocked<IImportUploadProcessor>;
  let importJobService: jest.Mocked<Pick<IImportJobApplicationService, 'createJob' | 'getJob'>>;
  let service: ExternalImportApplicationService;

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-10T00:00:00.000Z'));
    sourceRepository = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findByTarget: jest.fn().mockResolvedValue([{ id: 7, name: 'グループウェア', description: '現行のTSV' }]),
      findMappingDefinition: jest.fn(),
    } as unknown as jest.Mocked<IImportSourceRepository>;
    uploadRepository = {
      create: jest.fn().mockResolvedValue(upload()),
      findById: jest.fn().mockResolvedValue(upload()),
      markConsumed: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
      deleteUnconsumedBefore: jest.fn().mockResolvedValue(0),
    };
    processor = { preview: jest.fn().mockResolvedValue(preview()), execute: jest.fn() };
    importJobService = { createJob: jest.fn().mockResolvedValue({ id: 'job1' }), getJob: jest.fn() };
    service = new ExternalImportApplicationService(
      sourceRepository,
      uploadRepository,
      processor,
      importJobService as unknown as IImportJobApplicationService
    );
  });

  afterEach(() => jest.useRealTimers());

  it('選べる送信元は、その対象のマッピングを持つ送信元と「標準形式どおり」', async () => {
    const options = await service.getSourceOptions('SCHEDULE');

    expect(sourceRepository.findByTarget).toHaveBeenCalledWith('SCHEDULE');
    expect(options.map((option) => [option.id, option.name])).toEqual([[7, 'グループウェア'], [null, '標準形式どおり']]);
  });

  describe('upload', () => {
    const input = { target: 'SCHEDULE' as const, sourceId: 7, fileName: 'userSchedule.txt', content: new Uint8Array([1, 2, 3]), userId: 'u1' };

    it('ファイルを保管して、プレビューを返す', async () => {
      const result = await service.upload(input);

      expect(uploadRepository.create).toHaveBeenCalledWith({
        target: 'SCHEDULE', sourceId: 7, fileName: 'userSchedule.txt', content: input.content,
        contentHash: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81', createdBy: 'u1',
      });
      expect(processor.preview).toHaveBeenCalledWith('up1');
      expect(result).toEqual({ success: true, data: preview() });
    });

    it('実行されないまま7日を過ぎたファイルを消す', async () => {
      await service.upload(input);

      expect(uploadRepository.deleteUnconsumedBefore).toHaveBeenCalledWith(new Date('2027-01-03T00:00:00.000Z'));
    });

    it('読めなかったファイルは保管せず、理由を返す', async () => {
      processor.preview.mockRejectedValue(new ImportRuleError('ファイルに次の列がありません: 年月日'));

      const result = await service.upload(input);

      expect(result).toEqual({ success: false, error: 'ファイルに次の列がありません: 年月日' });
      expect(uploadRepository.delete).toHaveBeenCalledWith('up1');
    });

    it('空のファイルと、大きすぎるファイルは受け取らない', async () => {
      expect(await service.upload({ ...input, content: new Uint8Array(0) })).toEqual({ success: false, error: 'ファイルが空です' });
      expect(await service.upload({ ...input, content: new Uint8Array(10 * 1024 * 1024 + 1) })).toEqual({
        success: false, error: 'ファイルが大きすぎます（上限 10MB）',
      });
      expect(uploadRepository.create).not.toHaveBeenCalled();
    });

    it('予期しない障害は、そのまま伝える', async () => {
      processor.preview.mockRejectedValue(new Error('db down'));

      await expect(service.upload(input)).rejects.toThrow('db down');
    });
  });

  describe('requestExecution', () => {
    const input = { uploadId: 'up1', period, digest, userId: 'u1' };

    it('プレビューと同じ内容なら、取り込みのジョブを作る', async () => {
      const result = await service.requestExecution(input);

      expect(processor.preview).toHaveBeenCalledWith('up1', period);
      expect(importJobService.createJob).toHaveBeenCalledWith({
        type: 'SCHEDULE',
        options: { uploadId: 'up1', from: '2027-01-06', to: '2027-01-08', digest, sourceId: 7, sourceName: 'グループウェア', fileName: 'userSchedule.txt' },
        createdBy: 'u1',
      });
      expect(result).toEqual({ success: true, data: { jobId: 'job1' } });
    });

    it('作業実績は、取り込む WBS の名前をジョブの対象に残す（データの鮮度で、その WBS の最後の取り込みとして示すため）', async () => {
      processor.preview.mockResolvedValue(
        preview({
          target: 'WORK_RECORD',
          sourceName: '勤怠システム',
          fileName: 'work.csv',
          workRecord: {
            targetWbsNames: ['基幹刷新2027', '保守'], unmatchedProjects: [], unmatchedProjectRowCount: 0, outOfTargetRowCount: 0,
            unmatchedTasks: [], unmatchedTaskRowCount: 0, zeroHourRowCount: 0,
          },
        })
      );

      await service.requestExecution(input);

      expect(importJobService.createJob).toHaveBeenCalledWith({
        type: 'WORK_RECORD',
        targetProjectIds: ['基幹刷新2027', '保守'],
        options: { uploadId: 'up1', from: '2027-01-06', to: '2027-01-08', digest, sourceId: 7, sourceName: '勤怠システム', fileName: 'work.csv' },
        createdBy: 'u1',
      });
    });

    it('プレビューの後に内容が変わっていたら、ジョブを作らない', async () => {
      processor.preview.mockResolvedValue(preview({ digest: 'b'.repeat(64) }));

      const result = await service.requestExecution(input);

      expect(result).toEqual({ success: false, error: 'プレビューの後に、データか設定が変わりました。プレビューからやり直してください' });
      expect(importJobService.createJob).not.toHaveBeenCalled();
    });

    it('取り込めない内容なら、ジョブを作らない', async () => {
      processor.preview.mockResolvedValue(preview({ canExecute: false, blockReason: '取り込む行がありません' }));

      expect(await service.requestExecution(input)).toEqual({ success: false, error: '取り込む行がありません' });
      expect(importJobService.createJob).not.toHaveBeenCalled();
    });
  });

  describe('submit（API で受け取ったファイル）', () => {
    const input = { target: 'SCHEDULE' as const, sourceId: 7, fileName: 'userSchedule.txt', content: new Uint8Array([1, 2]), period, dryRun: false };

    it('検証に通れば、そのまま取り込みのジョブを作る', async () => {
      const result = await service.submit(input);

      expect(uploadRepository.create).toHaveBeenCalledWith(expect.objectContaining({ target: 'SCHEDULE', sourceId: 7, createdBy: null }));
      // 指定された期間で計画を立てる
      expect(processor.preview).toHaveBeenCalledWith('up1', period);
      expect(importJobService.createJob).toHaveBeenCalledWith({
        type: 'SCHEDULE',
        options: { uploadId: 'up1', from: '2027-01-06', to: '2027-01-08', digest, sourceId: 7, sourceName: 'グループウェア', fileName: 'userSchedule.txt', via: 'api' },
      });
      expect(result).toEqual({ status: 'accepted', jobId: 'job1', preview: preview() });
      expect(uploadRepository.delete).not.toHaveBeenCalled();
    });

    it('検証に通らなければ、ジョブを作らず、受け取ったファイルも残さない', async () => {
      const blocked = preview({ canExecute: false, blockReason: '読めない値のある行が 2 件あります。ファイルかマッピングを直してください', errorCount: 2 });
      processor.preview.mockResolvedValue(blocked);

      const result = await service.submit(input);

      expect(result).toEqual({ status: 'rejected', reason: '読めない値のある行が 2 件あります。ファイルかマッピングを直してください', preview: blocked });
      expect(importJobService.createJob).not.toHaveBeenCalled();
      expect(uploadRepository.delete).toHaveBeenCalledWith('up1');
    });

    it('dryRun なら、検証の結果だけを返し、ジョブを作らず、受け取ったファイルも残さない', async () => {
      const result = await service.submit({ ...input, dryRun: true });

      expect(result).toEqual({ status: 'validated', preview: preview() });
      expect(importJobService.createJob).not.toHaveBeenCalled();
      expect(uploadRepository.delete).toHaveBeenCalledWith('up1');
    });

    it('読めないファイル（マッピングがない など）は、理由を返す', async () => {
      processor.preview.mockRejectedValue(new ImportRuleError('送信元「グループウェア」には、スケジュールのマッピングがありません'));

      expect(await service.submit(input)).toEqual({
        status: 'rejected', reason: '送信元「グループウェア」には、スケジュールのマッピングがありません', preview: null,
      });
      expect(uploadRepository.delete).toHaveBeenCalledWith('up1');
    });

    it('空のファイルは受け取らない', async () => {
      expect(await service.submit({ ...input, content: new Uint8Array() })).toEqual({ status: 'rejected', reason: 'ファイルが空です', preview: null });
      expect(uploadRepository.create).not.toHaveBeenCalled();
    });

    it('予期しない障害は、そのまま伝える', async () => {
      processor.preview.mockRejectedValue(new Error('connection refused'));

      await expect(service.submit(input)).rejects.toThrow('connection refused');
    });
  });

  describe('discard（取り込まずにやめる）', () => {
    it('まだ取り込んでいないファイルを消す', async () => {
      await service.discard('up1');

      expect(uploadRepository.delete).toHaveBeenCalledWith('up1');
    });

    it('取り込み済みのファイルの記録は消さない', async () => {
      uploadRepository.findById.mockResolvedValue(upload({ content: null, consumedAt: new Date('2027-01-09T00:00:00.000Z') }));

      await service.discard('up1');

      expect(uploadRepository.delete).not.toHaveBeenCalled();
    });
  });

  describe('getExecutionStatus', () => {
    it('完了したジョブの結果を返す', async () => {
      importJobService.getJob.mockResolvedValue({ id: 'job1', type: 'SCHEDULE', status: 'COMPLETED', result: { createdCount: 3 } } as never);

      expect(await service.getExecutionStatus('job1')).toEqual({ jobId: 'job1', status: 'COMPLETED', result: { createdCount: 3 }, errorMessage: null });
    });

    it('作業実績の取り込みのジョブも返す', async () => {
      importJobService.getJob.mockResolvedValue({ id: 'job3', type: 'WORK_RECORD', status: 'RUNNING' } as never);

      expect(await service.getExecutionStatus('job3')).toEqual({ jobId: 'job3', status: 'RUNNING', result: null, errorMessage: null });
    });

    it('失敗したジョブの理由を返す', async () => {
      importJobService.getJob.mockResolvedValue({ id: 'job1', type: 'SCHEDULE', status: 'FAILED', errorDetails: { message: '取り込む行がありません' } } as never);

      expect(await service.getExecutionStatus('job1')).toEqual({ jobId: 'job1', status: 'FAILED', result: null, errorMessage: '取り込む行がありません' });
    });

    it('ファイルの取り込み以外のジョブは返さない', async () => {
      importJobService.getJob.mockResolvedValue({ id: 'job2', type: 'WBS', status: 'COMPLETED' } as never);

      expect(await service.getExecutionStatus('job2')).toBeNull();
    });
  });
});
