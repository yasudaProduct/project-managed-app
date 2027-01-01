import type { ImportTarget, StandardFieldDto } from '@/types/external-import';

/** 標準形式の項目。マッピング・検証・画面が参照する唯一の定義 */
export type StandardField = StandardFieldDto;

const SCHEDULE_FIELDS: readonly StandardField[] = [
  { key: 'userKey', label: '利用者キー', required: true, type: 'text', description: '外部システムでの利用者のキー（社員コードなど）' },
  { key: 'date', label: '日付', required: true, type: 'date', description: '予定の日' },
  { key: 'startTime', label: '開始時刻', required: false, type: 'time', description: '' },
  { key: 'endTime', label: '終了時刻', required: false, type: 'time', description: '' },
  { key: 'title', label: '件名', required: false, type: 'text', description: '' },
  { key: 'location', label: '場所', required: false, type: 'text', description: '' },
  { key: 'description', label: '内容', required: false, type: 'text', description: '' },
];

const WORK_RECORD_FIELDS: readonly StandardField[] = [
  { key: 'userKey', label: '利用者キー', required: true, type: 'text', description: '外部システムでの利用者のキー（社員コードなど）' },
  { key: 'date', label: '日付', required: true, type: 'date', description: '作業した日' },
  { key: 'projectKey', label: 'プロジェクトキー', required: true, type: 'text', description: '外部システムでのプロジェクトのキー。WBS に対応づける' },
  { key: 'taskKey', label: 'タスクキー', required: false, type: 'text', description: 'タスクNo。空なら WBS にだけ紐づく' },
  { key: 'hours', label: '作業時間', required: true, type: 'hours', description: '単位は時間' },
];

const STANDARD_FORMATS: Record<ImportTarget, readonly StandardField[]> = {
  SCHEDULE: SCHEDULE_FIELDS,
  WORK_RECORD: WORK_RECORD_FIELDS,
};

export function getStandardFields(target: ImportTarget): readonly StandardField[] {
  return STANDARD_FORMATS[target];
}

/**
 * 見本のファイルから候補をつなぐときに使う、項目のよくある呼び名。
 * 候補を出すためだけのもので、取り込みの結果には影響しない（つなぎは利用者が確かめて保存する）。
 */
const USER_KEY_NAMES = ['個人コード', '社員番号', '社員コード', '従業員番号', 'ユーザーID', '利用者ID', 'MEMBER_ID'];

const SUGGEST_NAMES: Record<ImportTarget, Record<string, string[]>> = {
  SCHEDULE: {
    userKey: USER_KEY_NAMES,
    date: ['年月日', '予定日'],
    startTime: ['開始時間', '開始'],
    endTime: ['終了時間', '終了'],
    title: ['タイトル', '予定'],
    location: [],
    description: ['備考', 'メモ'],
  },
  WORK_RECORD: {
    userKey: USER_KEY_NAMES,
    date: ['年月日', '作業日'],
    projectKey: ['プロジェクト', 'プロジェクトコード', 'プロジェクトID', '案件', '案件コード', 'PROJECT_ID'],
    taskKey: ['タスク', 'タスクNo', 'タスク番号', '作業コード', 'WBS番号', 'WBS_NO'],
    hours: ['時間', '工数', '実績時間'],
  },
};

/** 呼び名を比べるための形にする（全角・半角、大文字・小文字、空白、末尾の括弧書きの違いを無視する） */
function normalizeName(name: string): string {
  return name.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[(（\[].*[)）\]]$/, '');
}

/** 列名が、その項目を指していそうか */
export function isLikelyColumnOf(target: ImportTarget, field: StandardField, columnName: string): boolean {
  const names = [field.key, field.label, ...(SUGGEST_NAMES[target][field.key] ?? [])].map(normalizeName);
  return names.includes(normalizeName(columnName));
}
