import { MappingProfile } from '@/domains/external-import/mapping-profile';
import type { MappingDefinition, TabularData } from '@/types/external-import';

/** 現行のスケジュールTSV（グループウェアの出力）と同じ見出し */
const scheduleTable: TabularData = {
  columns: ['個人ｺｰﾄﾞ', '氏名', '登録区分', '年月日', '開始時間', '終了時間', 'ﾀｲﾄﾙ', '場所', '内容'],
  rows: [
    ['A0012', '山田 太郎', '', '2027/01/06 00:00:00', '10:00', '11:00', '定例会議', '第1会議室', '週次の進捗確認'],
    ['A0034', '佐藤 花子', '', '2027/01/07 00:00:00', '午前', '12:00', '健康診断', '', ''],
    ['', '', '', '2027/01/08 00:00:00', '9:30', '10:00', '朝会', 'オンライン', ''],
  ],
};

const scheduleDefinition: MappingDefinition = {
  readOptions: { delimiter: 'tab', encoding: 'sjis', headerRow: 1 },
  scopeUsers: 'IN_FILE',
  columns: {
    userKey: { kind: 'column', column: '個人ｺｰﾄﾞ' },
    date: { kind: 'column', column: '年月日', format: 'ymd_slash_dt' },
    startTime: { kind: 'column', column: '開始時間', format: 'hm_colon' },
    endTime: { kind: 'column', column: '終了時間', format: 'hm_colon' },
    title: { kind: 'column', column: 'ﾀｲﾄﾙ' },
    location: { kind: 'column', column: '場所' },
    description: { kind: 'column', column: '内容' },
  },
};

describe('MappingProfile', () => {
  describe('apply', () => {
    it('元の列を標準形式の項目に読み替える', () => {
      const { records } = MappingProfile.create('SCHEDULE', scheduleDefinition).apply(scheduleTable);

      expect(records[0]).toEqual({
        rowNumber: 2,
        values: {
          userKey: 'A0012',
          date: '2027-01-06',
          startTime: '10:00',
          endTime: '11:00',
          title: '定例会議',
          location: '第1会議室',
          description: '週次の進捗確認',
        },
        errors: [],
      });
    });

    it('読めない値は、行番号・項目・元の列・値とともにエラーにする', () => {
      const { records } = MappingProfile.create('SCHEDULE', scheduleDefinition).apply(scheduleTable);

      expect(records[1].errors).toEqual([
        {
          rowNumber: 3,
          field: 'startTime',
          fieldLabel: '開始時刻',
          column: '開始時間',
          value: '午前',
          message: '時刻として読めません',
        },
      ]);
      // 読めなかった項目は空にし、読めた項目はそのまま持つ
      expect(records[1].values.startTime).toBe('');
      expect(records[1].values.endTime).toBe('12:00');
    });

    it('必須の項目が空ならエラーにする', () => {
      const { records } = MappingProfile.create('SCHEDULE', scheduleDefinition).apply(scheduleTable);

      expect(records[2].errors).toEqual([
        { rowNumber: 4, field: 'userKey', fieldLabel: '利用者キー', column: '個人ｺｰﾄﾞ', value: '', message: '値がありません' },
      ]);
    });

    it('任意の項目は、空でもエラーにしない', () => {
      const { records } = MappingProfile.create('SCHEDULE', scheduleDefinition).apply(scheduleTable);

      expect(records[1].values.location).toBe('');
      expect(records[1].errors.map((e) => e.field)).toEqual(['startTime']);
    });

    it('対応づけていない任意の項目は空になる', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: { userKey: scheduleDefinition.columns.userKey, date: scheduleDefinition.columns.date },
      };
      const { records } = MappingProfile.create('SCHEDULE', definition).apply(scheduleTable);

      expect(records[0].values).toEqual({
        userKey: 'A0012', date: '2027-01-06', startTime: '', endTime: '', title: '', location: '', description: '',
      });
      expect(records[0].errors).toEqual([]);
    });

    it('固定値を入れられる', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: { ...scheduleDefinition.columns, location: { kind: 'constant', value: '本社' } },
      };
      const { records } = MappingProfile.create('SCHEDULE', definition).apply(scheduleTable);

      expect(records.map((r) => r.values.location)).toEqual(['本社', '本社', '本社']);
    });

    it('行番号は、見出しの行の位置から数える', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, readOptions: { ...scheduleDefinition.readOptions, headerRow: 3 } };
      const { records } = MappingProfile.create('SCHEDULE', definition).apply(scheduleTable);

      expect(records.map((r) => r.rowNumber)).toEqual([4, 5, 6]);
    });

    it('表が行ごとの行番号を持っていれば、それを使う（空行や改行を含む値があっても、ファイルの行とずれない）', () => {
      const table: TabularData = { ...scheduleTable, lineNumbers: [2, 5, 9] };
      const { records } = MappingProfile.create('SCHEDULE', scheduleDefinition).apply(table);

      expect(records.map((r) => r.rowNumber)).toEqual([2, 5, 9]);
      expect(records[1].errors[0].rowNumber).toBe(5);
    });

    it('分の作業時間を時間に直す', () => {
      const table: TabularData = {
        columns: ['社員番号', '作業日', '案件コード', '作業コード', '作業時間(分)'],
        rows: [['A0012', '20270106', 'PJ-001', 'D1-0003', '450'], ['A0034', '20270106', 'PJ-002', '', '-']],
      };
      const profile = MappingProfile.create('WORK_RECORD', {
        readOptions: { delimiter: 'comma', encoding: 'utf8', headerRow: 1 },
        scopeUsers: 'IN_FILE',
        columns: {
          userKey: { kind: 'column', column: '社員番号' },
          date: { kind: 'column', column: '作業日', format: 'ymd_compact' },
          projectKey: { kind: 'column', column: '案件コード' },
          taskKey: { kind: 'column', column: '作業コード' },
          hours: { kind: 'column', column: '作業時間(分)', format: 'minute' },
        },
      });
      const { records } = profile.apply(table);

      expect(records[0].values).toEqual({ userKey: 'A0012', date: '2027-01-06', projectKey: 'PJ-001', taskKey: 'D1-0003', hours: '7.5' });
      expect(records[1].errors).toEqual([
        { rowNumber: 3, field: 'hours', fieldLabel: '作業時間', column: '作業時間(分)', value: '-', message: '作業時間として読めません' },
      ]);
    });

    it('必須の項目を対応づけていないマッピングでは取り込めない', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, columns: { date: scheduleDefinition.columns.date } };

      expect(() => MappingProfile.create('SCHEDULE', definition).apply(scheduleTable)).toThrow(
        '必須の項目が対応づけられていません: 利用者キー'
      );
    });

    it('マッピングの列がファイルにないと取り込めない', () => {
      const table: TabularData = { columns: ['個人ｺｰﾄﾞ', '日付'], rows: [['A0012', '2027/01/06']] };

      expect(() => MappingProfile.create('SCHEDULE', scheduleDefinition).apply(table)).toThrow(
        'ファイルに次の列がありません: 年月日、開始時間、終了時間、ﾀｲﾄﾙ、場所、内容'
      );
    });
  });

  describe('previewCells', () => {
    it('対応づけていない項目は「未設定」として返す（設定の途中でも結果を見られる）', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, columns: { date: scheduleDefinition.columns.date } };
      const rows = MappingProfile.create('SCHEDULE', definition).previewCells(scheduleTable, 2);

      expect(rows).toHaveLength(2);
      expect(rows[0].rowNumber).toBe(2);
      expect(rows[0].cells.userKey).toEqual({ kind: 'unset' });
      expect(rows[0].cells.date).toEqual({ kind: 'ok', value: '2027-01-06' });
      expect(rows[0].cells.title).toEqual({ kind: 'unset' });
    });

    it('読めない値と空の値を区別して返す', () => {
      const rows = MappingProfile.create('SCHEDULE', scheduleDefinition).previewCells(scheduleTable, 5);

      expect(rows[1].cells.startTime).toEqual({ kind: 'error', raw: '午前', message: '時刻として読めません' });
      expect(rows[1].cells.location).toEqual({ kind: 'empty' });
      expect(rows[2].cells.userKey).toEqual({ kind: 'error', raw: '', message: '値がありません' });
    });
  });

  describe('create', () => {
    it('標準形式にない項目は受け付けない', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: { ...scheduleDefinition.columns, unknown: { kind: 'column', column: '氏名' } },
      };

      expect(() => MappingProfile.create('SCHEDULE', definition)).toThrow('標準形式にない項目です: unknown');
    });

    it('その項目で使えない書式は受け付けない', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: { ...scheduleDefinition.columns, date: { kind: 'column', column: '年月日', format: 'hm_colon' } },
      };

      expect(() => MappingProfile.create('SCHEDULE', definition)).toThrow('日付 では使えない書式です: hm_colon');
    });

    it('見出しの行は1以上でなければならない', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, readOptions: { ...scheduleDefinition.readOptions, headerRow: 0 } };

      expect(() => MappingProfile.create('SCHEDULE', definition)).toThrow('見出しの行は1以上で指定してください');
    });
  });

  describe('missingRequiredFields', () => {
    it('対応づけていない必須の項目を返す', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, columns: { title: scheduleDefinition.columns.title } };

      expect(MappingProfile.create('SCHEDULE', definition).missingRequiredFields().map((f) => f.key)).toEqual(['userKey', 'date']);
    });

    it('固定値が空の必須の項目は、対応づけていないものとして扱う', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: { ...scheduleDefinition.columns, userKey: { kind: 'constant', value: ' ' } },
      };

      expect(MappingProfile.create('SCHEDULE', definition).missingRequiredFields().map((f) => f.key)).toEqual(['userKey']);
    });
  });

  describe('identity（標準形式どおり）', () => {
    it('標準形式の項目名を見出しにしたCSVを、読み替えなしで読む', () => {
      const table: TabularData = {
        columns: ['userKey', 'date', 'startTime', 'endTime', 'title', 'location', 'description'],
        rows: [['A0012', '2027-01-06', '10:00', '11:00', '定例会議', '', '']],
      };
      const profile = MappingProfile.identity('SCHEDULE');

      expect(profile.definition.readOptions).toEqual({ delimiter: 'comma', encoding: 'utf8', headerRow: 1 });
      expect(profile.apply(table).records[0].values).toEqual({
        userKey: 'A0012', date: '2027-01-06', startTime: '10:00', endTime: '11:00', title: '定例会議', location: '', description: '',
      });
    });

    it('任意の列がないファイルも読める', () => {
      const table: TabularData = { columns: ['userKey', 'date', 'projectKey', 'hours'], rows: [['A0012', '2027-01-06', 'PJ-001', '7.5']] };

      expect(MappingProfile.identity('WORK_RECORD').apply(table).records[0].values).toEqual({
        userKey: 'A0012', date: '2027-01-06', projectKey: 'PJ-001', taskKey: '', hours: '7.5',
      });
    });
  });

  describe('suggest（見本のファイルからの候補）', () => {
    it('列名が標準形式の項目名と同じ列をつなぎ、書式を推定する', () => {
      const table: TabularData = {
        columns: ['社員番号', '日付', '開始時刻', '件名'],
        rows: [['A0012', '2027/01/06', '0930', '朝会']],
      };
      const profile = MappingProfile.suggest('SCHEDULE', table, { delimiter: 'comma', encoding: 'utf8', headerRow: 1 });

      expect(profile.definition.columns).toEqual({
        userKey: { kind: 'column', column: '社員番号' },
        date: { kind: 'column', column: '日付', format: 'ymd_slash' },
        startTime: { kind: 'column', column: '開始時刻', format: 'hm_compact' },
        title: { kind: 'column', column: '件名' },
      });
      expect(profile.definition.scopeUsers).toBe('IN_FILE');
    });

    it('よくある別の呼び名の列もつなぐ（全角・半角と前後の空白の違いは無視する）', () => {
      const profile = MappingProfile.suggest('SCHEDULE', scheduleTable, { delimiter: 'tab', encoding: 'sjis', headerRow: 1 });

      expect(profile.definition.columns).toEqual(scheduleDefinition.columns);
    });

    it('同じ列を2つの項目にはつながない', () => {
      const table: TabularData = { columns: ['日付', '時間'], rows: [['2027-01-06', '7.5']] };
      const profile = MappingProfile.suggest('WORK_RECORD', table, { delimiter: 'comma', encoding: 'utf8', headerRow: 1 });

      expect(profile.definition.columns).toEqual({
        date: { kind: 'column', column: '日付', format: 'ymd_hyphen' },
        hours: { kind: 'column', column: '時間', format: 'hour' },
      });
    });
  });

  describe('withDetectedFormats', () => {
    it('書式を決めていない日付・時刻・作業時間の列に、見本の値から推定した書式を入れる', () => {
      const definition: MappingDefinition = {
        ...scheduleDefinition,
        columns: {
          userKey: { kind: 'column', column: '個人ｺｰﾄﾞ' },
          date: { kind: 'column', column: '年月日' },
          startTime: { kind: 'column', column: '開始時間', format: 'hm_compact' },
          location: { kind: 'constant', value: '本社' },
        },
      };
      const profile = MappingProfile.create('SCHEDULE', definition).withDetectedFormats(scheduleTable);

      expect(profile.definition.columns).toEqual({
        userKey: { kind: 'column', column: '個人ｺｰﾄﾞ' },
        date: { kind: 'column', column: '年月日', format: 'ymd_slash_dt' },
        // 利用者が選んだ書式は変えない
        startTime: { kind: 'column', column: '開始時間', format: 'hm_compact' },
        location: { kind: 'constant', value: '本社' },
      });
    });

    it('ファイルにない列の書式は、標準形式の書式にする', () => {
      const definition: MappingDefinition = { ...scheduleDefinition, columns: { date: { kind: 'column', column: 'ない列' } } };
      const profile = MappingProfile.create('SCHEDULE', definition).withDetectedFormats(scheduleTable);

      expect(profile.definition.columns.date).toEqual({ kind: 'column', column: 'ない列', format: 'ymd_hyphen' });
    });
  });
});
