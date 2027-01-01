import { ImportSettingsApplicationService } from '@/applications/external-import/import-settings-application-service';
import type { IImportSourceRepository } from '@/applications/external-import/iimport-source-repository';
import type { ITabularFileParser } from '@/applications/external-import/itabular-file-parser';
import type { IUserRepository } from '@/applications/user/iuser-repository';
import { ImportRuleError } from '@/domains/external-import/import-rule-error';
import { User } from '@/domains/user/user';
import type { MappingDefinition, TabularData } from '@/types/external-import';

const readOptions = { delimiter: 'tab', encoding: 'sjis', headerRow: 1 } as const;

const definition: MappingDefinition = {
  readOptions,
  scopeUsers: 'IN_FILE',
  columns: {
    userKey: { kind: 'column', column: '個人ｺｰﾄﾞ' },
    date: { kind: 'column', column: '年月日', format: 'ymd_slash_dt' },
  },
};

const table: TabularData = {
  columns: ['個人ｺｰﾄﾞ', '年月日', '開始時間'],
  rows: [['A0012', '2027/01/06 00:00:00', '10:00'], ['A0034', '2027/01/07 00:00:00', '午前']],
  lineNumbers: [2, 3],
};

describe('ImportSettingsApplicationService', () => {
  let sourceRepository: jest.Mocked<IImportSourceRepository>;
  let parser: jest.Mocked<ITabularFileParser>;
  let service: ImportSettingsApplicationService;

  beforeEach(() => {
    sourceRepository = {
      findAll: jest.fn(),
      findById: jest.fn().mockResolvedValue({ id: 7, name: 'グループウェア', description: null }),
      findByName: jest.fn().mockResolvedValue(null),
      findByTarget: jest.fn(),
      findMappingDefinition: jest.fn().mockResolvedValue(definition),
      findAllWithMappings: jest.fn().mockResolvedValue([
        {
          id: 7, name: 'グループウェア', description: '現行のTSV',
          mappings: [{ target: 'SCHEDULE', updatedAt: new Date('2027-01-01T03:00:00.000Z'), updatedBy: 'u1' }],
        },
        { id: 8, name: '勤怠システム', description: null, mappings: [] },
      ]),
      create: jest.fn().mockResolvedValue({ id: 9, name: '新しい送信元', description: null }),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
      saveMappingDefinition: jest.fn().mockResolvedValue(undefined),
      findByBuiltinKey: jest.fn(),
      findByTokenHash: jest.fn(),
      saveToken: jest.fn(),
    };
    parser = {
      parse: jest.fn().mockReturnValue(table),
      detectReadOptions: jest.fn().mockReturnValue(readOptions),
    };
    const userRepository = {
      findAll: jest.fn().mockResolvedValue([
        User.createFromDb({ id: 'u1', name: '山田 太郎', email: 'yamada@example.com', displayName: '山田', costPerHour: 3000 }),
      ]),
    } as unknown as IUserRepository;
    service = new ImportSettingsApplicationService(sourceRepository, parser, userRepository);
  });

  it('送信元の一覧を、対象ごとのマッピングの有無と更新者の名前つきで返す', async () => {
    expect(await service.listSources()).toEqual([
      {
        id: 7, name: 'グループウェア', description: '現行のTSV', isBuiltin: false, token: null,
        mappings: [{ target: 'SCHEDULE', updatedAt: '2027-01-01T03:00:00.000Z', updatedByName: '山田 太郎' }],
      },
      { id: 8, name: '勤怠システム', description: null, isBuiltin: false, token: null, mappings: [] },
    ]);
  });

  it('API トークンを発行済みの送信元は、発行した日時と人を返す（トークンそのものは返さない）', async () => {
    sourceRepository.findAllWithMappings.mockResolvedValue([
      {
        id: 8, name: '勤怠システム', description: null, builtinKey: null, mappings: [],
        token: { issuedAt: new Date('2027-01-02T04:00:00.000Z'), issuedBy: 'u1' },
      },
    ]);

    const [item] = await service.listSources();

    expect(item.token).toEqual({ issuedAt: '2027-01-02T04:00:00.000Z', issuedByName: '山田 太郎' });
  });

  it('当システムが使う送信元（月報のデータベース）は、一覧でそれと分かるようにする', async () => {
    sourceRepository.findAllWithMappings.mockResolvedValue([
      { id: 1, name: '月報（MySQL）', description: null, builtinKey: 'GEPPO_MYSQL', token: null, mappings: [] },
    ]);

    expect(await service.listSources()).toEqual([{ id: 1, name: '月報（MySQL）', description: null, isBuiltin: true, token: null, mappings: [] }]);
  });

  it('当システムが使う送信元は削除できない（名前は変えられる）', async () => {
    sourceRepository.findById.mockResolvedValue({ id: 1, name: '月報（MySQL）', description: null, builtinKey: 'GEPPO_MYSQL' });

    expect(await service.deleteSource(1)).toEqual({
      success: false, error: 'この送信元は、月報のデータベースからの取り込みで使うため、削除できません',
    });
    expect(sourceRepository.delete).not.toHaveBeenCalled();
    expect(await service.updateSource(1, { name: '月報', description: '' })).toEqual({ success: true, data: undefined });
  });

  describe('送信元の登録', () => {
    it('名前の前後の空白を除いて登録する', async () => {
      const result = await service.createSource({ name: ' 新しい送信元 ', description: '' });

      expect(sourceRepository.create).toHaveBeenCalledWith({ name: '新しい送信元', description: null });
      expect(result).toEqual({ success: true, data: { id: 9 } });
    });

    it('同じ名前の送信元があれば登録しない', async () => {
      sourceRepository.findByName.mockResolvedValue({ id: 7, name: 'グループウェア', description: null, builtinKey: null });

      expect(await service.createSource({ name: 'グループウェア', description: '' })).toEqual({
        success: false, error: '同じ名前の送信元があります',
      });
      expect(sourceRepository.create).not.toHaveBeenCalled();
    });

    it('名前を変えるとき、自分自身の名前とは重複にしない', async () => {
      sourceRepository.findByName.mockResolvedValue({ id: 7, name: 'グループウェア', description: null, builtinKey: null });

      expect(await service.updateSource(7, { name: 'グループウェア', description: '説明を変える' })).toEqual({ success: true, data: undefined });
      expect(sourceRepository.update).toHaveBeenCalledWith(7, { name: 'グループウェア', description: '説明を変える' });
    });

    it('ない送信元は変えられない', async () => {
      sourceRepository.findById.mockResolvedValue(null);

      expect(await service.updateSource(99, { name: 'x', description: '' })).toEqual({ success: false, error: '送信元が見つかりません' });
      expect(await service.deleteSource(99)).toEqual({ success: false, error: '送信元が見つかりません' });
    });

    it('送信元を削除する', async () => {
      expect(await service.deleteSource(7)).toEqual({ success: true, data: undefined });
      expect(sourceRepository.delete).toHaveBeenCalledWith(7);
    });
  });

  describe('getMappingEditor', () => {
    it('標準形式の項目・書式の選択肢・保存済みのマッピングを返す', async () => {
      const editor = await service.getMappingEditor(7, 'SCHEDULE');

      expect(editor).toMatchObject({ source: { id: 7, name: 'グループウェア' }, target: 'SCHEDULE', definition });
      expect(editor?.fields.map((field) => field.key)).toEqual(['userKey', 'date', 'startTime', 'endTime', 'title', 'location', 'description']);
      expect(editor?.formats.date.map((format) => format.id)).toContain('ymd_slash_dt');
    });

    it('まだマッピングがなければ definition は null', async () => {
      sourceRepository.findMappingDefinition.mockResolvedValue(null);

      expect((await service.getMappingEditor(7, 'WORK_RECORD'))?.definition).toBeNull();
    });

    it('ない送信元は null', async () => {
      sourceRepository.findById.mockResolvedValue(null);

      expect(await service.getMappingEditor(99, 'SCHEDULE')).toBeNull();
    });
  });

  describe('readSample（見本のファイルを読む）', () => {
    const content = new Uint8Array([1, 2, 3]);

    it('読み方を指定しなければ推定し、先頭の行だけを見本として返す', async () => {
      const rows = Array.from({ length: 60 }, (_, index) => [`A${index}`, '2027/01/06 00:00:00', '10:00']);
      parser.parse.mockReturnValue({ columns: table.columns, rows, lineNumbers: rows.map((_, index) => index + 2) });

      const result = await service.readSample({ target: 'SCHEDULE', content });

      expect(parser.detectReadOptions).toHaveBeenCalledWith(content);
      expect(parser.parse).toHaveBeenCalledWith(content, readOptions);
      expect(result).toMatchObject({ success: true, data: { readOptions, totalRows: 60 } });
      if (result.success) {
        expect(result.data.table.rows).toHaveLength(50);
        expect(result.data.table.lineNumbers).toHaveLength(50);
        // 列名から推定した、つなぎの候補
        expect(result.data.suggested.columns.userKey).toEqual({ kind: 'column', column: '個人ｺｰﾄﾞ' });
        expect(result.data.suggested.columns.date).toEqual({ kind: 'column', column: '年月日', format: 'ymd_slash_dt' });
      }
    });

    it('読み方を指定すれば、そのとおりに読む', async () => {
      const specified = { delimiter: 'comma', encoding: 'utf8', headerRow: 3 } as const;

      await service.readSample({ target: 'SCHEDULE', content, readOptions: specified });

      expect(parser.detectReadOptions).not.toHaveBeenCalled();
      expect(parser.parse).toHaveBeenCalledWith(content, specified);
    });

    it('読めないファイルは、理由を返す', async () => {
      parser.parse.mockImplementation(() => {
        throw new ImportRuleError('見出しの行（1行目）がありません');
      });

      expect(await service.readSample({ target: 'SCHEDULE', content })).toEqual({ success: false, error: '見出しの行（1行目）がありません' });
    });
  });

  describe('previewMapping（設定の途中の変換結果）', () => {
    it('書式を推定し、見本の行を変換した結果と、足りないものを返す', async () => {
      const draft: MappingDefinition = {
        ...definition,
        columns: { date: { kind: 'column', column: '年月日' }, startTime: { kind: 'column', column: '開始時間' }, title: { kind: 'column', column: 'ない列' } },
      };

      const result = await service.previewMapping({ target: 'SCHEDULE', definition: draft, table });

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data.definition.columns.date).toEqual({ kind: 'column', column: '年月日', format: 'ymd_slash_dt' });
      expect(result.data.missingRequired).toEqual([{ key: 'userKey', label: '利用者キー' }]);
      expect(result.data.missingColumns).toEqual(['ない列']);
      expect(result.data.rows[0].cells.date).toEqual({ kind: 'ok', value: '2027-01-06' });
      expect(result.data.rows[1].cells.startTime).toEqual({ kind: 'error', raw: '午前', message: '時刻として読めません' });
      expect(result.data.errorRowCount).toBe(1);
      expect(result.data.canSave).toBe(false);
    });

    it('必須の項目がそろっていれば、見本に読めない値があっても保存できる（ファイルの側を直すこともあるため）', async () => {
      const result = await service.previewMapping({ target: 'SCHEDULE', definition, table });

      expect(result).toMatchObject({ success: true, data: { missingRequired: [], canSave: true } });
    });

    it('標準形式にない項目を含む設定は、理由を返す', async () => {
      const broken = { ...definition, columns: { ...definition.columns, unknown: { kind: 'column', column: 'x' } } } as MappingDefinition;

      expect(await service.previewMapping({ target: 'SCHEDULE', definition: broken, table })).toEqual({
        success: false, error: '標準形式にない項目です: unknown',
      });
    });
  });

  describe('saveMapping', () => {
    it('必須の項目がそろったマッピングを、保存した人と一緒に保存する', async () => {
      const result = await service.saveMapping({ sourceId: 7, target: 'SCHEDULE', definition, userId: 'u1' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(sourceRepository.saveMappingDefinition).toHaveBeenCalledWith(7, 'SCHEDULE', definition, 'u1');
    });

    it('必須の項目がそろっていないマッピングは保存しない', async () => {
      const draft: MappingDefinition = { ...definition, columns: { date: definition.columns.date } };

      expect(await service.saveMapping({ sourceId: 7, target: 'SCHEDULE', definition: draft, userId: 'u1' })).toEqual({
        success: false, error: '必須の項目が対応づけられていません: 利用者キー',
      });
      expect(sourceRepository.saveMappingDefinition).not.toHaveBeenCalled();
    });

    it('使わない設定（空の固定値）は保存しない', async () => {
      const draft: MappingDefinition = { ...definition, columns: { ...definition.columns, location: { kind: 'constant', value: ' ' } } };

      await service.saveMapping({ sourceId: 7, target: 'SCHEDULE', definition: draft, userId: 'u1' });

      expect(sourceRepository.saveMappingDefinition).toHaveBeenCalledWith(7, 'SCHEDULE', definition, 'u1');
    });

    it('ない送信元には保存しない', async () => {
      sourceRepository.findById.mockResolvedValue(null);

      expect(await service.saveMapping({ sourceId: 99, target: 'SCHEDULE', definition, userId: 'u1' })).toEqual({
        success: false, error: '送信元が見つかりません',
      });
    });
  });
});
