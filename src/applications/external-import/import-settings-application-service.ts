import { inject, injectable } from 'inversify';
import { SYMBOL } from '@/types/symbol';
import type { ActionResult } from '@/types/action-result';
import { toActionResult } from '@/applications/shared/to-action-result';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import type { ImportSource } from '@/domains/external-import/import-source';
import { IMPORT_UPLOAD_MAX_BYTES } from '@/domains/external-import/import-upload';
import { MappingProfile } from '@/domains/external-import/mapping-profile';
import { getStandardFields } from '@/domains/external-import/standard-format';
import { VALUE_FORMATS } from '@/domains/external-import/value-format';
import type {
  ColumnMapping,
  ImportSourceListItemDto,
  ImportTarget,
  MappingDefinition,
  MappingEditorDto,
  MappingPreviewDto,
  ReadOptions,
  SampleFileDto,
  TabularData,
} from '@/types/external-import';
import type { IImportSourceRepository } from './iimport-source-repository';
import type { ITabularFileParser } from './itabular-file-parser';

/** 設定画面に返す、見本の行数 */
const SAMPLE_ROW_LIMIT = 50;

const RULE_ERRORS = [ImportRuleError];

export interface ImportSourceInput {
  name: string;
  description: string;
}

export interface IImportSettingsApplicationService {
  listSources(): Promise<ImportSourceListItemDto[]>;
  createSource(input: ImportSourceInput): Promise<ActionResult<{ id: number }>>;
  updateSource(id: number, input: ImportSourceInput): Promise<ActionResult<void>>;
  deleteSource(id: number): Promise<ActionResult<void>>;
  getMappingEditor(sourceId: number, target: ImportTarget): Promise<MappingEditorDto | null>;
  /** 見本のファイルを読む。readOptions を省くと、読み方を推定する */
  readSample(input: { target: ImportTarget; content: Uint8Array; readOptions?: ReadOptions }): Promise<ActionResult<SampleFileDto>>;
  /** 設定の途中のマッピングを、見本の行に当てる */
  previewMapping(input: { target: ImportTarget; definition: MappingDefinition; table: TabularData }): Promise<ActionResult<MappingPreviewDto>>;
  saveMapping(input: {
    sourceId: number;
    target: ImportTarget;
    definition: MappingDefinition;
    userId: string | null;
  }): Promise<ActionResult<void>>;
}

/** 送信元とマッピングの設定 */
@injectable()
export class ImportSettingsApplicationService implements IImportSettingsApplicationService {
  constructor(
    @inject(SYMBOL.IImportSourceRepository) private readonly sourceRepository: IImportSourceRepository,
    @inject(SYMBOL.ITabularFileParser) private readonly parser: ITabularFileParser,
    @inject(SYMBOL.IUserRepository) private readonly userRepository: IUserRepository
  ) { }

  async listSources(): Promise<ImportSourceListItemDto[]> {
    const [sources, users] = await Promise.all([this.sourceRepository.findAllWithMappings(), this.userRepository.findAll()]);
    const userNameById = new Map(users.map((user) => [user.id, user.name]));

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      isBuiltin: Boolean(source.builtinKey),
      token: source.token
        ? {
          issuedAt: source.token.issuedAt.toISOString(),
          issuedByName: source.token.issuedBy ? userNameById.get(source.token.issuedBy) ?? null : null,
        }
        : null,
      mappings: source.mappings.map((mapping) => ({
        target: mapping.target,
        updatedAt: mapping.updatedAt.toISOString(),
        updatedByName: mapping.updatedBy ? userNameById.get(mapping.updatedBy) ?? null : null,
      })),
    }));
  }

  async createSource(input: ImportSourceInput): Promise<ActionResult<{ id: number }>> {
    return toActionResult(RULE_ERRORS, async () => {
      const values = await this.validateSource(input, null);
      const created = await this.sourceRepository.create(values);
      return { id: created.id };
    });
  }

  async updateSource(id: number, input: ImportSourceInput): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      await this.findSourceOrThrow(id);
      await this.sourceRepository.update(id, await this.validateSource(input, id));
    });
  }

  async deleteSource(id: number): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      const source = await this.findSourceOrThrow(id);
      if (source.builtinKey) {
        throw new ImportRuleError('この送信元は、月報のデータベースからの取り込みで使うため、削除できません');
      }
      await this.sourceRepository.delete(id);
    });
  }

  async getMappingEditor(sourceId: number, target: ImportTarget): Promise<MappingEditorDto | null> {
    const source = await this.sourceRepository.findById(sourceId);
    if (!source) return null;

    return {
      source: { id: source.id, name: source.name },
      target,
      fields: getStandardFields(target).map((field) => ({ ...field })),
      formats: { date: [...VALUE_FORMATS.date], time: [...VALUE_FORMATS.time], hours: [...VALUE_FORMATS.hours] },
      definition: await this.sourceRepository.findMappingDefinition(sourceId, target),
    };
  }

  async readSample(input: { target: ImportTarget; content: Uint8Array; readOptions?: ReadOptions }): Promise<ActionResult<SampleFileDto>> {
    return toActionResult(RULE_ERRORS, async () => {
      if (input.content.byteLength === 0) throw new ImportRuleError('ファイルが空です');
      if (input.content.byteLength > IMPORT_UPLOAD_MAX_BYTES) {
        throw new ImportRuleError(`ファイルが大きすぎます（上限 ${IMPORT_UPLOAD_MAX_BYTES / 1024 / 1024}MB）`);
      }
      const readOptions = input.readOptions ?? this.parser.detectReadOptions(input.content);
      const parsed = this.parser.parse(input.content, readOptions);
      const table: TabularData = {
        columns: parsed.columns,
        rows: parsed.rows.slice(0, SAMPLE_ROW_LIMIT),
        lineNumbers: parsed.lineNumbers?.slice(0, SAMPLE_ROW_LIMIT),
      };
      return {
        readOptions,
        table,
        totalRows: parsed.rows.length,
        suggested: MappingProfile.suggest(input.target, table, readOptions).definition,
      };
    });
  }

  async previewMapping(input: { target: ImportTarget; definition: MappingDefinition; table: TabularData }): Promise<ActionResult<MappingPreviewDto>> {
    return toActionResult(RULE_ERRORS, async () => {
      const profile = MappingProfile.create(input.target, input.definition).withDetectedFormats(input.table);
      const rows = profile.previewCells(input.table, SAMPLE_ROW_LIMIT);
      const missingRequired = profile.missingRequiredFields().map(({ key, label }) => ({ key, label }));
      return {
        definition: profile.definition,
        rows,
        missingRequired,
        missingColumns: profile.missingColumns(input.table),
        errorRowCount: rows.filter((row) => Object.values(row.cells).some((cell) => cell.kind === 'error')).length,
        // 見本に読めない値があっても保存はできる（ファイルの側を直すこともあるため）。取り込みのときに止まる
        canSave: missingRequired.length === 0,
      };
    });
  }

  async saveMapping(input: {
    sourceId: number;
    target: ImportTarget;
    definition: MappingDefinition;
    userId: string | null;
  }): Promise<ActionResult<void>> {
    return toActionResult(RULE_ERRORS, async () => {
      await this.findSourceOrThrow(input.sourceId);

      const definition: MappingDefinition = { ...input.definition, columns: withoutEmptyConstants(input.definition.columns) };
      const profile = MappingProfile.create(input.target, definition);
      const missingRequired = profile.missingRequiredFields();
      if (missingRequired.length > 0) {
        throw new ImportRuleError(`必須の項目が対応づけられていません: ${missingRequired.map((field) => field.label).join('、')}`);
      }
      await this.sourceRepository.saveMappingDefinition(input.sourceId, input.target, definition, input.userId);
    });
  }

  private async findSourceOrThrow(id: number): Promise<ImportSource> {
    const source = await this.sourceRepository.findById(id);
    if (!source) throw new ImportRuleError('送信元が見つかりません');
    return source;
  }

  /** 名前を整え、他の送信元と重ならないことを確かめる */
  private async validateSource(input: ImportSourceInput, selfId: number | null): Promise<{ name: string; description: string | null }> {
    const name = input.name.trim();
    if (name === '') throw new ImportRuleError('送信元の名前を入力してください');
    const sameName = await this.sourceRepository.findByName(name);
    if (sameName && sameName.id !== selfId) throw new ImportRuleError('同じ名前の送信元があります');
    return { name, description: input.description.trim() === '' ? null : input.description.trim() };
  }
}

/** 値の入っていない固定値は、設定していないのと同じなので保存しない */
function withoutEmptyConstants(columns: Record<string, ColumnMapping>): Record<string, ColumnMapping> {
  return Object.fromEntries(
    Object.entries(columns).filter(([, mapping]) => mapping.kind === 'column' || mapping.value.trim() !== '')
  );
}
