import type { FormattedFieldType, StandardFieldType, ValueFormatDto } from '@/types/external-import';

type PatternFormat = ValueFormatDto & { pattern: RegExp };

const DATE_FORMATS: readonly PatternFormat[] = [
  { id: 'ymd_hyphen', label: '2027-01-06', pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})$/ },
  { id: 'ymd_slash', label: '2027/01/06', pattern: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/ },
  { id: 'ymd_compact', label: '20270106', pattern: /^(\d{4})(\d{2})(\d{2})$/ },
  { id: 'ymd_slash_dt', label: '2027/01/06 10:00:00（日付だけ使う）', pattern: /^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+\d{1,2}:\d{2}(?::\d{2})?$/ },
  { id: 'ymd_hyphen_dt', label: '2027-01-06 10:00:00（日付だけ使う）', pattern: /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]\d{1,2}:\d{2}(?::\d{2})?/ },
];

const TIME_FORMATS: readonly PatternFormat[] = [
  { id: 'hm_colon', label: '9:30 / 09:30', pattern: /^(\d{1,2}):(\d{2})(?::\d{2})?$/ },
  { id: 'hm_compact', label: '0930', pattern: /^(\d{2})(\d{2})$/ },
];

const HOURS_FORMATS: readonly ValueFormatDto[] = [
  { id: 'hour', label: '時間（例: 7.5）' },
  { id: 'minute', label: '分（例: 450 → 7.5）' },
];

const toDto = ({ id, label }: ValueFormatDto): ValueFormatDto => ({ id, label });

/** 項目の型ごとの、選べる書式の一覧 */
export const VALUE_FORMATS: Record<FormattedFieldType, readonly ValueFormatDto[]> = {
  date: DATE_FORMATS.map(toDto),
  time: TIME_FORMATS.map(toDto),
  hours: HOURS_FORMATS,
};

/** 標準形式そのものの書式（読み替えなしのマッピングで使う） */
export const STANDARD_VALUE_FORMAT: Record<FormattedFieldType, string> = {
  date: 'ymd_hyphen',
  time: 'hm_colon',
  hours: 'hour',
};

const TYPE_NAMES: Record<FormattedFieldType, string> = { date: '日付', time: '時刻', hours: '作業時間' };

export function isFormattedType(type: StandardFieldType): type is FormattedFieldType {
  return type !== 'text';
}

export function typeName(type: FormattedFieldType): string {
  return TYPE_NAMES[type];
}

export function isKnownFormat(type: FormattedFieldType, formatId: string): boolean {
  return VALUE_FORMATS[type].some((format) => format.id === formatId);
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** 実在する日付なら YYYY-MM-DD を返す。暦の日付として扱い、タイムゾーンを持たせない */
function toCalendarDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseDate(value: string, formatId: string): string | null {
  const match = DATE_FORMATS.find((format) => format.id === formatId)?.pattern.exec(value);
  if (!match) return null;
  return toCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function parseTime(value: string, formatId: string): string | null {
  const match = TIME_FORMATS.find((format) => format.id === formatId)?.pattern.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}

function parseHours(value: string, formatId: string): string | null {
  if (value === '' || !HOURS_FORMATS.some((format) => format.id === formatId)) return null;
  const amount = Number(value.replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount < 0) return null;
  const hours = formatId === 'minute' ? amount / 60 : amount;
  return String(Math.round(hours * 100) / 100);
}

/**
 * 元の値を、標準形式の値（日付は YYYY-MM-DD、時刻は HH:mm、作業時間は時間）に変換する。
 * 読めない値は null を返す。
 */
export function parseValue(type: StandardFieldType, raw: string, formatId?: string): string | null {
  const value = raw.trim();
  if (type === 'text') return value;
  const format = formatId ?? STANDARD_VALUE_FORMAT[type];
  if (type === 'date') return parseDate(value, format);
  if (type === 'time') return parseTime(value, format);
  return parseHours(value, format);
}

/**
 * 見本の値から書式を推定する。最も多くの値を読める書式を選ぶ。
 * 作業時間は値から単位を見分けられないため、列名に「分」があるかで決める。
 */
export function detectFormat(type: FormattedFieldType, values: string[], columnName = ''): string {
  if (type === 'hours') return columnName.includes('分') ? 'minute' : 'hour';

  const samples = values.filter((value) => value.trim() !== '');
  let best = VALUE_FORMATS[type][0].id;
  let bestCount = 0;
  for (const format of VALUE_FORMATS[type]) {
    const count = samples.filter((value) => parseValue(type, value, format.id) !== null).length;
    if (count > bestCount) {
      best = format.id;
      bestCount = count;
    }
  }
  return best;
}
