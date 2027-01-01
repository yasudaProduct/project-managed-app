import { TextDecoder } from 'util';
import { injectable } from 'inversify';
import { parse } from 'csv-parse/sync';
import type { ITabularFileParser } from '@/applications/external-import/itabular-file-parser';
import type { FileEncoding, ReadOptions, TabularData } from '@/types/external-import';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';

const ENCODINGS: Record<FileEncoding, { label: string; name: string }> = {
  utf8: { label: 'UTF-8', name: 'utf-8' },
  sjis: { label: 'Shift_JIS', name: 'shift_jis' },
};

const DELIMITERS = { comma: ',', tab: '\t' } as const;

interface ParsedRecord {
  record: string[];
  info: { lines: number };
}

/** CSV / TSV を読む。読み方（区切り文字・文字コード・見出しの行）は、マッピングの設定に従う */
@injectable()
export class CsvTabularFileParser implements ITabularFileParser {
  parse(content: Uint8Array, options: ReadOptions): TabularData {
    const text = this.decode(content, options.encoding);

    const parsed = parse(text, {
      delimiter: DELIMITERS[options.delimiter],
      from_line: options.headerRow,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
      info: true,
    }) as unknown as ParsedRecord[];

    const [header, ...body] = parsed;
    const columns = (header?.record ?? []).map((name) => name.trim());
    if (columns.every((name) => name === '')) {
      throw new ImportRuleError(`見出しの行（${options.headerRow}行目）がありません`);
    }
    const duplicated = columns.filter((name, index) => name !== '' && columns.indexOf(name) !== index);
    if (duplicated.length > 0) {
      throw new ImportRuleError(`見出しに同じ名前の列があります: ${[...new Set(duplicated)].join('、')}`);
    }

    return {
      columns,
      rows: body.map(({ record }) => columns.map((_, index) => record[index] ?? '')),
      lineNumbers: body.map(({ info }) => info.lines),
    };
  }

  detectReadOptions(content: Uint8Array): ReadOptions {
    // UTF-8 として読めなければ Shift_JIS とみなす（UTF-8 は不正なバイト列を検出できるため、先に試す）
    let encoding: FileEncoding = 'utf8';
    let text: string;
    try {
      text = this.decode(content, 'utf8');
    } catch {
      encoding = 'sjis';
      text = new TextDecoder(ENCODINGS.sjis.name).decode(content);
    }
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    const count = (char: string) => firstLine.split(char).length - 1;
    return { delimiter: count('\t') > count(',') ? 'tab' : 'comma', encoding, headerRow: 1 };
  }

  private decode(content: Uint8Array, encoding: FileEncoding): string {
    const { label, name } = ENCODINGS[encoding];
    try {
      // fatal: 設定と違う文字コードのファイルを、文字化けしたまま取り込まない。BOM は取り除かれる
      return new TextDecoder(name, { fatal: true }).decode(content);
    } catch {
      throw new ImportRuleError(`ファイルの文字コードが、マッピングの設定（${label}）と合いません`);
    }
  }
}
