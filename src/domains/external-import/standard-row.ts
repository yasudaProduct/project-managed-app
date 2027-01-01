import type { StandardRecord } from '@/types/external-import';

/** スケジュールの標準形式の1行（1人の1件の予定）。キーは外部システムの値のまま持つ */
export interface ScheduleStandardRow {
  rowNumber: number;
  userKey: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm（なければ ''） */
  startTime: string;
  /** HH:mm（なければ ''） */
  endTime: string;
  title: string;
  location: string;
  description: string;
}

/** 作業実績の標準形式の1行（1人 × 1日 × 1つの作業）。キーは外部システムの値のまま持つ */
export interface WorkRecordStandardRow {
  rowNumber: number;
  userKey: string;
  /** YYYY-MM-DD */
  date: string;
  projectKey: string;
  /** タスクNo（なければ ''） */
  taskKey: string;
  /** 作業時間（単位は時間） */
  hours: number;
}

export function toScheduleStandardRow(record: StandardRecord): ScheduleStandardRow {
  const { values } = record;
  return {
    rowNumber: record.rowNumber,
    userKey: values.userKey,
    date: values.date,
    startTime: values.startTime,
    endTime: values.endTime,
    title: values.title,
    location: values.location,
    description: values.description,
  };
}

export function toWorkRecordStandardRow(record: StandardRecord): WorkRecordStandardRow {
  const { values } = record;
  return {
    rowNumber: record.rowNumber,
    userKey: values.userKey,
    date: values.date,
    projectKey: values.projectKey,
    taskKey: values.taskKey,
    hours: Number(values.hours),
  };
}
