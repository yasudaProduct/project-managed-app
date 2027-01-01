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
