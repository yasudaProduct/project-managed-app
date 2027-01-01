import { createHash } from 'crypto';
import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { ActionResult } from '@/types/action-result';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { IImportJobApplicationService } from '@/applications/import-job/import-job-application-service';
import { STANDARD_FORMAT_SOURCE_NAME } from '@/domains/external-import/import-source';
import { IMPORT_UPLOAD_MAX_BYTES, IMPORT_UPLOAD_RETENTION_DAYS } from '@/domains/external-import/import-upload';
import type {
  ImportExecutionResult,
  ImportExecutionStatusDto,
  ImportPeriod,
  ImportPreviewDto,
  ImportSourceOptionDto,
  ImportSubmissionResult,
  ImportTarget,
} from '@/types/external-import';
import type { ImportJobType } from '@/types/import-job';
import type { IImportSourceRepository } from './iimport-source-repository';
import type { IImportUploadRepository } from './iimport-upload-repository';
import type { IImportUploadProcessor } from './import-upload-processor';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';

const JOB_TYPE_BY_TARGET: Record<ImportTarget, ImportJobType> = {
  SCHEDULE: 'SCHEDULE',
  WORK_RECORD: 'WORK_RECORD',
};

export interface IExternalImportApplicationService {
  /** 取り込むときに選べる送信元（その対象のマッピングを持つもの）。先頭は「標準形式どおり」 */
  getSourceOptions(target: ImportTarget): Promise<ImportSourceOptionDto[]>;
  /** ファイルを受け取って保管し、取り込みの計画（プレビュー）を返す */
  upload(input: {
    target: ImportTarget;
    sourceId: number | null;
    fileName: string;
    content: Uint8Array;
    userId: string | null;
  }): Promise<ActionResult<ImportPreviewDto>>;
  /** 期間を変えて、計画を立て直す */
  preview(uploadId: string, period?: ImportPeriod): Promise<ActionResult<ImportPreviewDto>>;
  /** プレビューで確認した内容の取り込みを、ジョブとして実行する */
  requestExecution(input: {
    uploadId: string;
    period: ImportPeriod;
    digest: string;
    userId: string | null;
  }): Promise<ActionResult<{ jobId: string }>>;
  /**
   * API で受け取ったファイルを、確認を挟まずに処理する。
   * 検証に通ればそのまま取り込みのジョブを作り、通らなければ何も書き込まない。dryRun なら検証だけを行う
   */
  submit(input: {
    target: ImportTarget;
    sourceId: number;
    fileName: string;
    content: Uint8Array;
    period: ImportPeriod;
    dryRun: boolean;
  }): Promise<ImportSubmissionResult>;
  getExecutionStatus(jobId: string): Promise<ImportExecutionStatusDto | null>;
  /** 取り込まずにやめるとき、受け取ったファイルを消す */
  discard(uploadId: string): Promise<void>;
}

/** 取り込めない理由として利用者に返すエラー。それ以外の障害はそのまま伝える */
const RULE_ERRORS = [ImportRuleError];

/** 外部からの取り込みの、画面と API 向けの窓口 */
@injectable()
export class ExternalImportApplicationService implements IExternalImportApplicationService {
  constructor(
    @inject(SYMBOL.IImportSourceRepository) private readonly sourceRepository: IImportSourceRepository,
    @inject(SYMBOL.IImportUploadRepository) private readonly uploadRepository: IImportUploadRepository,
    @inject(SYMBOL.IImportUploadProcessor) private readonly processor: IImportUploadProcessor,
    @inject(SYMBOL.IImportJobApplicationService) private readonly importJobService: IImportJobApplicationService
  ) { }

  async getSourceOptions(target: ImportTarget): Promise<ImportSourceOptionDto[]> {
    const sources = await this.sourceRepository.findByTarget(target);
    return [
      ...sources.map((source) => ({ id: source.id, name: source.name, description: source.description })),
      { id: null, name: STANDARD_FORMAT_SOURCE_NAME, description: '当システムの標準形式で出力した CSV（UTF-8・カンマ区切り）' },
    ];
  }

  async upload(input: {
    target: ImportTarget;
    sourceId: number | null;
    fileName: string;
    content: Uint8Array;
    userId: string | null;
  }): Promise<ActionResult<ImportPreviewDto>> {
    return toActionResult(RULE_ERRORS, () => this.storeAndPreview(input));
  }

  async preview(uploadId: string, period?: ImportPeriod): Promise<ActionResult<ImportPreviewDto>> {
    return toActionResult(RULE_ERRORS, () => this.processor.preview(uploadId, period));
  }

  async requestExecution(input: {
    uploadId: string;
    period: ImportPeriod;
    digest: string;
    userId: string | null;
  }): Promise<ActionResult<{ jobId: string }>> {
    return toActionResult(RULE_ERRORS, () => this.createJob(input));
  }

  async submit(input: {
    target: ImportTarget;
    sourceId: number;
    fileName: string;
    content: Uint8Array;
    period: ImportPeriod;
    dryRun: boolean;
  }): Promise<ImportSubmissionResult> {
    let preview: ImportPreviewDto;
    try {
      preview = await this.storeAndPreview({ ...input, userId: null });
    } catch (error) {
      if (error instanceof ImportRuleError) return { status: 'rejected', reason: error.message, preview: null };
      throw error;
    }

    if (!preview.canExecute) {
      await this.uploadRepository.delete(preview.uploadId);
      return { status: 'rejected', reason: preview.blockReason ?? '取り込めません', preview };
    }
    if (input.dryRun) {
      await this.uploadRepository.delete(preview.uploadId);
      return { status: 'validated', preview };
    }

    const job = await this.importJobService.createJob(this.jobOptionsOf(preview, input.period, { via: 'api' }));
    return { status: 'accepted', jobId: job.id, preview };
  }

  private async storeAndPreview(input: {
    target: ImportTarget;
    sourceId: number | null;
    fileName: string;
    content: Uint8Array;
    userId: string | null;
    /** 省くと、ファイルの日付の範囲を期間にする */
    period?: ImportPeriod;
  }): Promise<ImportPreviewDto> {
    if (input.content.byteLength === 0) throw new ImportRuleError('ファイルが空です');
    if (input.content.byteLength > IMPORT_UPLOAD_MAX_BYTES) {
      throw new ImportRuleError(`ファイルが大きすぎます（上限 ${IMPORT_UPLOAD_MAX_BYTES / 1024 / 1024}MB）`);
    }

    const retentionMs = IMPORT_UPLOAD_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    await this.uploadRepository.deleteUnconsumedBefore(new Date(Date.now() - retentionMs));

    const upload = await this.uploadRepository.create({
      target: input.target,
      sourceId: input.sourceId,
      fileName: input.fileName,
      content: input.content,
      contentHash: createHash('sha256').update(input.content).digest('hex'),
      createdBy: input.userId,
    });

    try {
      return await (input.period ? this.processor.preview(upload.id, input.period) : this.processor.preview(upload.id));
    } catch (error) {
      // 読めなかったファイルは保管しない
      await this.uploadRepository.delete(upload.id);
      throw error;
    }
  }

  private async createJob(input: {
    uploadId: string;
    period: ImportPeriod;
    digest: string;
    userId: string | null;
  }): Promise<{ jobId: string }> {
    // ジョブを作る前に確かめ、取り込めないものを実行待ちに積まない
    const preview = await this.processor.preview(input.uploadId, input.period);
    if (preview.digest !== input.digest) {
      throw new ImportRuleError('プレビューの後に、データか設定が変わりました。プレビューからやり直してください');
    }
    if (!preview.canExecute) throw new ImportRuleError(preview.blockReason ?? '取り込めません');

    const job = await this.importJobService.createJob({
      ...this.jobOptionsOf(preview, input.period),
      ...(input.userId ? { createdBy: input.userId } : {}),
    });
    return { jobId: job.id };
  }

  /** 確認した計画を取り込む、ジョブの内容 */
  private jobOptionsOf(preview: ImportPreviewDto, period: ImportPeriod, extraOptions: Record<string, unknown> = {}) {
    return {
      type: JOB_TYPE_BY_TARGET[preview.target],
      // 作業実績は、取り込む WBS の名前を対象に残す。データの鮮度で、その WBS を最後に取り込んだ日時として示す
      ...(preview.workRecord ? { targetProjectIds: preview.workRecord.targetWbsNames } : {}),
      options: {
        uploadId: preview.uploadId,
        from: period.from,
        to: period.to,
        digest: preview.digest,
        sourceId: preview.sourceId,
        sourceName: preview.sourceName,
        fileName: preview.fileName,
        ...extraOptions,
      },
    };
  }

  async discard(uploadId: string): Promise<void> {
    const upload = await this.uploadRepository.findById(uploadId);
    // 取り込み済みのものは、何を取り込んだかの記録として残す
    if (!upload || upload.consumedAt) return;
    await this.uploadRepository.delete(uploadId);
  }

  async getExecutionStatus(jobId: string): Promise<ImportExecutionStatusDto | null> {
    const job = await this.importJobService.getJob(jobId);
    if (!job || !Object.values(JOB_TYPE_BY_TARGET).includes(job.type)) return null;

    const message = job.errorDetails?.message;
    return {
      jobId: job.id,
      status: job.status,
      result: job.status === 'COMPLETED' ? ((job.result ?? null) as ImportExecutionResult | null) : null,
      errorMessage: job.status === 'FAILED' ? (typeof message === 'string' ? message : '取り込みに失敗しました') : null,
    };
  }
}
