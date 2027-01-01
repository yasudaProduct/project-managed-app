/**
 * @jest-environment node
 */
import { CsvTabularFileParser } from '@/infrastructures/external-import/csv-tabular-file-parser';

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('CsvTabularFileParser', () => {
  const parser = new CsvTabularFileParser();

  it('カンマ区切り・UTF-8 のファイルを、見出しと行に分ける', () => {
    const table = parser.parse(utf8('userKey,date,title\nA0012,2027-01-06,定例会議\nA0034,2027-01-07,健康診断\n'), {
      delimiter: 'comma', encoding: 'utf8', headerRow: 1,
    });

    expect(table.columns).toEqual(['userKey', 'date', 'title']);
    expect(table.rows).toEqual([['A0012', '2027-01-06', '定例会議'], ['A0034', '2027-01-07', '健康診断']]);
    expect(table.lineNumbers).toEqual([2, 3]);
  });

  it('タブ区切り・Shift_JIS のファイルを読む', () => {
    // 「個人ｺｰﾄﾞ\t氏名\r\nA0012\t山田\r\n」を Shift_JIS にしたもの
    const bytes = Uint8Array.from([
      0x8c, 0xc2, 0x90, 0x6c, 0xba, 0xb0, 0xc4, 0xde, 0x09, 0x8e, 0x81, 0x96, 0xbc, 0x0d, 0x0a,
      0x41, 0x30, 0x30, 0x31, 0x32, 0x09, 0x8e, 0x52, 0x93, 0x63, 0x0d, 0x0a,
    ]);
    const table = parser.parse(bytes, { delimiter: 'tab', encoding: 'sjis', headerRow: 1 });

    expect(table.columns).toEqual(['個人ｺｰﾄﾞ', '氏名']);
    expect(table.rows).toEqual([['A0012', '山田']]);
  });

  it('UTF-8 の BOM を取り除く', () => {
    const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('userKey,date\nA0012,2027-01-06\n')]);

    expect(parser.parse(bytes, { delimiter: 'comma', encoding: 'utf8', headerRow: 1 }).columns).toEqual(['userKey', 'date']);
  });

  it('見出しの行より前の行を読み飛ばす', () => {
    const table = parser.parse(utf8('出力日: 2027-01-08\n\n社員番号,日付\nA0012,2027/01/06\n'), {
      delimiter: 'comma', encoding: 'utf8', headerRow: 3,
    });

    expect(table.columns).toEqual(['社員番号', '日付']);
    expect(table.rows).toEqual([['A0012', '2027/01/06']]);
    expect(table.lineNumbers).toEqual([4]);
  });

  it('引用符で囲んだ値の中の区切り文字と改行を、値として読む', () => {
    const table = parser.parse(utf8('title,description\n"会議, 定例","1行目\n2行目"\n次,の行\n'), {
      delimiter: 'comma', encoding: 'utf8', headerRow: 1,
    });

    expect(table.rows).toEqual([['会議, 定例', '1行目\n2行目'], ['次', 'の行']]);
    expect(table.lineNumbers).toEqual([3, 4]);
  });

  it('空行を読み飛ばし、行番号はファイルの行のままにする', () => {
    const table = parser.parse(utf8('a,b\n1,2\n\n3,4\n'), { delimiter: 'comma', encoding: 'utf8', headerRow: 1 });

    expect(table.rows).toEqual([['1', '2'], ['3', '4']]);
    expect(table.lineNumbers).toEqual([2, 4]);
  });

  it('列の数が足りない行は、足りない列を空として読む', () => {
    const table = parser.parse(utf8('a,b,c\n1,2\n'), { delimiter: 'comma', encoding: 'utf8', headerRow: 1 });

    expect(table.rows).toEqual([['1', '2', '']]);
  });

  it('見出しの前後の空白を取り除く', () => {
    expect(parser.parse(utf8(' a , b \n1,2\n'), { delimiter: 'comma', encoding: 'utf8', headerRow: 1 }).columns).toEqual(['a', 'b']);
  });

  it('文字コードが設定と合わないファイルは読めない', () => {
    // Shift_JIS の「氏名」は UTF-8 として不正なバイト列
    const bytes = Uint8Array.from([0x8e, 0x81, 0x96, 0xbc, 0x0a, 0x41, 0x0a]);

    expect(() => parser.parse(bytes, { delimiter: 'comma', encoding: 'utf8', headerRow: 1 })).toThrow(
      'ファイルの文字コードが、マッピングの設定（UTF-8）と合いません'
    );
  });

  it('見出しの行がないファイルは読めない', () => {
    expect(() => parser.parse(utf8(''), { delimiter: 'comma', encoding: 'utf8', headerRow: 1 })).toThrow(
      '見出しの行（1行目）がありません'
    );
  });

  it('見出しに同じ名前の列があるファイルは読めない', () => {
    expect(() => parser.parse(utf8('a,b,a\n1,2,3\n'), { delimiter: 'comma', encoding: 'utf8', headerRow: 1 })).toThrow(
      '見出しに同じ名前の列があります: a'
    );
  });

  describe('detectReadOptions（見本のファイルから読み方を推定する）', () => {
    it('UTF-8 として読めるカンマ区切りのファイル', () => {
      expect(parser.detectReadOptions(utf8('社員番号,日付\nA0012,2027-01-06\n'))).toEqual({ delimiter: 'comma', encoding: 'utf8', headerRow: 1 });
    });

    it('UTF-8 として読めないファイルは Shift_JIS、タブの多い見出しはタブ区切りにする', () => {
      const bytes = Uint8Array.from([0x8c, 0xc2, 0x90, 0x6c, 0xba, 0xb0, 0xc4, 0xde, 0x09, 0x8e, 0x81, 0x96, 0xbc, 0x0d, 0x0a]);

      expect(parser.detectReadOptions(bytes)).toEqual({ delimiter: 'tab', encoding: 'sjis', headerRow: 1 });
    });

    it('値の中にカンマがあっても、タブの数が多ければタブ区切りにする', () => {
      expect(parser.detectReadOptions(utf8('a\tb\tc,d\n1\t2\t3\n')).delimiter).toBe('tab');
    });
  });
});
