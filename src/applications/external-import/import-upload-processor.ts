import { createHash } from 'crypto';
import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import { STANDARD_FORMAT_SOURCE_NAME } from '@/domains/external-import/import-source';
import type { ImportUpload } from '@/domains/external-import/import-upload';
import { MappingProfile } from '@/domains/external-import/mapping-profile';
import {
  IMPORT_TARGET_LABELS,
  type ImportExecutionResult,
  type ImportPeriod,
  type ImportPreviewDto,
} from '@/types/external-import';
import type { IImportSourceRepository } from './iimport-source-repository';
import type { IImportUploadRepository } from './iimport-upload-repository';
import type { ITabularFileParser } from './itabular-file-parser';
import type { IScheduleImportService, ScheduleImportPlan } from './schedule-import-service';
import type { IWorkRecordImportService, WorkRecordImportPlan } from './work-record-import-service';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';

export interface IImportUploadProcessor {
  /** 受け取ったファイルを標準形式に読み替え、取り込みの計画を返す（書き込まない） */
  preview(uploadId: string, period?: ImportPeriod): Promise<ImportPreviewDto>;
  /**
   * 受け取ったファイルを取り込む。
   * expectedDigest を渡すと、プレビューのときと計画が変わっていれば取り込まない。
   */
  execute(uploadId: string, period: ImportPeriod, expectedDigest?: string): Promise<ImportExecutionResult>;
}

/** 対象ごとの取り込みの計画 */
type TargetPlan =
  | { target: 'SCHEDULE'; plan: ScheduleImportPlan }
  | { target: 'WORK_RECORD'; plan: WorkRecordImportPlan };

interface PreparedImport {
  upload: ImportUpload;
  sourceName: string;
  profile: MappingProfile;
  planned: TargetPlan;
  digest: string;
}

/**
 * 受け取ったファイルの処理。画面・API のどちらから受け取っても、ここを通る。
 * ファイル → マッピング → 標準形式の行 → 対象ごとの取り込み、の順に進める。
 */
@injectable()
export class ImportUploadProcessor implements IImportUploadProcessor {
  constructor(
    @inject(SYMBOL.IImportUploadRepository) private readonly uploadRepository: IImportUploadRepository,
    @inject(SYMBOL.IImportSourceRepository) private readonly sourceRepository: IImportSourceRepository,
    @inject(SYMBOL.ITabularFileParser) private readonly parser: ITabularFileParser,
    @inject(SYMBOL.IScheduleImportService) private readonly scheduleImportService: IScheduleImportService,
    @inject(SYMBOL.IWorkRecordImportService) private readonly workRecordImportService: IWorkRecordImportService
  ) { }

  async preview(uploadId: string, period?: ImportPeriod): Promise<ImportPreviewDto> {
    const { upload, sourceName, planned, digest } = await this.prepare(uploadId, period);
    return {
      ...planned.plan.summary,
      uploadId: upload.id,
      target: upload.target,
      sourceId: upload.sourceId,
      sourceName,
      fileName: upload.fileName,
      digest,
    };
  }

  async execute(uploadId: string, period: ImportPeriod, expectedDigest?: string): Promise<ImportExecutionResult> {
    const { upload, sourceName, profile, planned, digest } = await this.prepare(uploadId, period);
    if (expectedDigest !== undefined && digest !== expectedDigest) {
      throw new ImportRuleError('プレビューの後に、データか設定が変わりました。プレビューからやり直してください');
    }

    const { deletedCount, createdCount } =
      planned.target === 'SCHEDULE'
        ? await this.scheduleImportService.execute(planned.plan)
        : await this.workRecordImportService.execute(planned.plan);
    await this.uploadRepository.markConsumed(upload.id);

    const { summary } = planned.plan;
    return {
      target: upload.target,
      sourceId: upload.sourceId,
      sourceName,
      fileName: upload.fileName,
      period,
      totalRows: summary.totalRows,
      deletedCount,
      createdCount,
      outOfPeriodCount: summary.outOfPeriodCount,
      unmatchedRowCount: summary.unmatchedRowCount,
      unmatchedUsers: summary.unmatchedUsers,
      mapping: profile.definition,
      ...(summary.workRecord ? { workRecord: summary.workRecord } : {}),
    };
  }

  private async prepare(uploadId: string, period?: ImportPeriod): Promise<PreparedImport> {
    const upload = await this.uploadRepository.findById(uploadId);
    if (!upload) throw new ImportRuleError('受け取ったファイルが見つかりません。ファイルを選び直してください');
    if (upload.consumedAt || !upload.content) throw new ImportRuleError('このファイルは取り込み済みです。ファイルを選び直してください');
    const { sourceName, profile } = await this.loadProfile(upload);
    const table = this.parser.parse(upload.content, profile.definition.readOptions);
    const { records } = profile.apply(table);
    const input = { records, sourceId: upload.sourceId, usersMode: profile.definition.scopeUsers, period };
    const planned: TargetPlan =
      upload.target === 'SCHEDULE'
        ? { target: 'SCHEDULE', plan: await this.scheduleImportService.plan(input) }
        : { target: 'WORK_RECORD', plan: await this.workRecordImportService.plan(input) };

    return { upload, sourceName, profile, planned, digest: digestOf(planned) };
  }

  private async loadProfile(upload: ImportUpload): Promise<{ sourceName: string; profile: MappingProfile }> {
    if (upload.sourceId === null) {
      return { sourceName: STANDARD_FORMAT_SOURCE_NAME, profile: MappingProfile.identity(upload.target) };
    }
    const source = await this.sourceRepository.findById(upload.sourceId);
    if (!source) throw new ImportRuleError('送信元が見つかりません');
    const definition = await this.sourceRepository.findMappingDefinition(source.id, upload.target);
    if (!definition) {
      throw new ImportRuleError(`送信元「${source.name}」には、${IMPORT_TARGET_LABELS[upload.target]}のマッピングがありません`);
    }
    return { sourceName: source.name, profile: MappingProfile.create(upload.target, definition) };
  }
}

/** 計画の内容のダイジェスト。書き込む内容と、利用者に示した要約の両方を含める */
function digestOf(planned: TargetPlan): string {
  const { sampleColumns, sampleRows, ...summary } = planned.plan.summary;
  void sampleColumns;
  void sampleRows;
  const written =
    planned.target === 'SCHEDULE'
      ? { scopeUserIds: planned.plan.scopeUserIds, schedules: planned.plan.schedules }
      : { scope: planned.plan.scope, workRecords: planned.plan.workRecords };
  const content = JSON.stringify({ summary, ...written });
  return createHash('sha256').update(content).digest('hex');
}
