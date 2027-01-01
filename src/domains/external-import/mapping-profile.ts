import type {
  ColumnMapping,
  ImportTarget,
  MappingDefinition,
  PreviewCell,
  PreviewRow,
  ReadOptions,
  RowError,
  StandardRecord,
  TabularData,
} from '@/types/external-import';
import { getStandardFields, isLikelyColumnOf, type StandardField } from './standard-format';
import { detectFormat, isFormattedType, isKnownFormat, parseValue, STANDARD_VALUE_FORMAT, typeName } from './value-format';
import { ImportRuleError } from './import-rule-error';

const STANDARD_READ_OPTIONS: ReadOptions = { delimiter: 'comma', encoding: 'utf8', headerRow: 1 };

function isSet(mapping: ColumnMapping | undefined): mapping is ColumnMapping {
  if (!mapping) return false;
  return mapping.kind === 'column' || mapping.value.trim() !== '';
}

/**
 * マッピング。ファイルの表を、対象の標準形式に読み替える設定。
 * できることは「列の対応・固定値・書式」だけに限る（式・条件分岐・結合は持たない）。
 */
export class MappingProfile {
  private constructor(
    public readonly target: ImportTarget,
    public readonly definition: MappingDefinition,
    private readonly fields: readonly StandardField[]
  ) { }

  static create(target: ImportTarget, definition: MappingDefinition): MappingProfile {
    const fields = getStandardFields(target);
    if (!Number.isInteger(definition.readOptions.headerRow) || definition.readOptions.headerRow < 1) {
      throw new ImportRuleError('見出しの行は1以上で指定してください');
    }
    for (const [key, mapping] of Object.entries(definition.columns)) {
      const field = fields.find((candidate) => candidate.key === key);
      if (!field) throw new ImportRuleError(`標準形式にない項目です: ${key}`);
      if (mapping.kind === 'column' && mapping.format !== undefined) {
        if (!isFormattedType(field.type) || !isKnownFormat(field.type, mapping.format)) {
          throw new ImportRuleError(`${field.label} では使えない書式です: ${mapping.format}`);
        }
      }
    }
    return new MappingProfile(target, definition, fields);
  }

  /** 標準形式どおりのファイル用（項目のキーを見出しにした UTF-8 のCSV）。読み替えをしないマッピング */
  static identity(target: ImportTarget): MappingProfile {
    const columns: Record<string, ColumnMapping> = {};
    for (const field of getStandardFields(target)) {
      columns[field.key] = { kind: 'column', column: field.key };
    }
    return MappingProfile.create(target, { readOptions: { ...STANDARD_READ_OPTIONS }, columns, scopeUsers: 'IN_FILE' });
  }

  /**
   * 見本のファイルから、マッピングの候補を作る。
   * 列名が項目の名前（よくある別の呼び名を含む）と同じ列だけをつなぎ、書式は見本の値から推定する。
   * 推定できない項目は、利用者がつなぐ。
   */
  static suggest(target: ImportTarget, table: TabularData, readOptions: ReadOptions): MappingProfile {
    const columns: Record<string, ColumnMapping> = {};
    const used = new Set<string>();
    for (const field of getStandardFields(target)) {
      const column = table.columns.find((name) => !used.has(name) && isLikelyColumnOf(target, field, name));
      if (column === undefined) continue;
      used.add(column);
      columns[field.key] = { kind: 'column', column };
    }
    return MappingProfile.create(target, { readOptions, columns, scopeUsers: 'IN_FILE' }).withDetectedFormats(table);
  }

  /**
   * 書式を決めていない日付・時刻・作業時間の列に、見本の値から推定した書式を入れたマッピングを返す。
   * 既に決めてある書式は変えない。
   */
  withDetectedFormats(table: TabularData): MappingProfile {
    const columns: Record<string, ColumnMapping> = {};
    for (const [key, mapping] of Object.entries(this.definition.columns)) {
      const field = this.fields.find((candidate) => candidate.key === key);
      if (!field || mapping.kind !== 'column' || mapping.format !== undefined || !isFormattedType(field.type)) {
        columns[key] = mapping;
        continue;
      }
      const format = table.columns.includes(mapping.column)
        ? detectFormat(field.type, columnValues(table, mapping.column), mapping.column)
        : STANDARD_VALUE_FORMAT[field.type];
      columns[key] = { ...mapping, format };
    }
    return new MappingProfile(this.target, { ...this.definition, columns }, this.fields);
  }

  /** 対応づけていない必須の項目 */
  missingRequiredFields(): StandardField[] {
    return this.fields.filter((field) => field.required && !isSet(this.definition.columns[field.key]));
  }

  /** マッピングが使う列のうち、ファイルにないもの */
  missingColumns(table: TabularData): string[] {
    const used = this.fields
      .map((field) => this.definition.columns[field.key])
      .filter((mapping): mapping is Extract<ColumnMapping, { kind: 'column' }> => mapping?.kind === 'column')
      .map((mapping) => mapping.column);
    return [...new Set(used)].filter((column) => !table.columns.includes(column));
  }

  /**
   * 表を標準形式に読み替える。
   * 読めない値はその行のエラーとして返す（取り込むかどうかは、呼び出す側が決める）。
   * 任意の列がファイルにない場合は、その項目を空として扱う（標準形式どおりのファイルで任意の列を省けるようにするため）。
   */
  apply(table: TabularData): { records: StandardRecord[] } {
    const missingRequired = this.missingRequiredFields();
    if (missingRequired.length > 0) {
      throw new ImportRuleError(`必須の項目が対応づけられていません: ${missingRequired.map((field) => field.label).join('、')}`);
    }
    const missingColumns = this.missingColumns(table).filter((column) => !this.isOptionalIdentityColumn(column));
    if (missingColumns.length > 0) {
      throw new ImportRuleError(`ファイルに次の列がありません: ${missingColumns.join('、')}`);
    }

    const records = table.rows.map((row, index): StandardRecord => {
      const rowNumber = this.rowNumberOf(table, index);
      const values: Record<string, string> = {};
      const errors: RowError[] = [];
      for (const field of this.fields) {
        const mapping = this.definition.columns[field.key];
        const cell = this.convert(field, mapping, row, table);
        values[field.key] = cell.kind === 'ok' ? cell.value : '';
        if (cell.kind === 'error') {
          errors.push({
            rowNumber,
            field: field.key,
            fieldLabel: field.label,
            ...(mapping?.kind === 'column' ? { column: mapping.column } : {}),
            value: cell.raw,
            message: cell.message,
          });
        }
      }
      return { rowNumber, values, errors };
    });
    return { records };
  }

  /** 先頭の数行の変換結果（設定の途中でも見られるよう、対応づけていない項目は「未設定」で返す） */
  previewCells(table: TabularData, limit: number): PreviewRow[] {
    return table.rows.slice(0, limit).map((row, index) => {
      const cells: Record<string, PreviewCell> = {};
      for (const field of this.fields) {
        cells[field.key] = this.convert(field, this.definition.columns[field.key], row, table);
      }
      return { rowNumber: this.rowNumberOf(table, index), cells };
    });
  }

  /** ファイルの中の行番号。表が持っていればそれを使い、なければ見出しの行から数える */
  private rowNumberOf(table: TabularData, index: number): number {
    return table.lineNumbers?.[index] ?? this.definition.readOptions.headerRow + 1 + index;
  }

  /** 標準形式どおりのマッピングで、任意の項目の列か（ファイルになくてもよい） */
  private isOptionalIdentityColumn(column: string): boolean {
    const field = this.fields.find((candidate) => candidate.key === column);
    const mapping = field ? this.definition.columns[field.key] : undefined;
    return !!field && !field.required && mapping?.kind === 'column' && mapping.column === field.key;
  }

  private convert(field: StandardField, mapping: ColumnMapping | undefined, row: string[], table: TabularData): PreviewCell {
    if (!mapping || (mapping.kind === 'constant' && mapping.value.trim() === '')) return { kind: 'unset' };

    let raw: string;
    let format: string | undefined;
    if (mapping.kind === 'constant') {
      raw = mapping.value;
    } else {
      const columnIndex = table.columns.indexOf(mapping.column);
      if (columnIndex < 0) return field.required ? { kind: 'error', raw: '', message: '列がありません' } : { kind: 'empty' };
      raw = row[columnIndex] ?? '';
      format = mapping.format;
    }

    if (raw.trim() === '') {
      return field.required ? { kind: 'error', raw: '', message: '値がありません' } : { kind: 'empty' };
    }
    if (!isFormattedType(field.type)) return { kind: 'ok', value: raw.trim() };

    const value = parseValue(field.type, raw, format ?? STANDARD_VALUE_FORMAT[field.type]);
    return value === null
      ? { kind: 'error', raw: raw.trim(), message: `${typeName(field.type)}として読めません` }
      : { kind: 'ok', value };
  }
}

function columnValues(table: TabularData, column: string): string[] {
  const index = table.columns.indexOf(column);
  return table.rows.map((row) => row[index] ?? '');
}
