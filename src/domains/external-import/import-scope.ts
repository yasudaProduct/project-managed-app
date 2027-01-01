import type { ScopeUsersMode } from '@/types/external-import';
import { parseValue } from './value-format';
import { ImportRuleError } from './import-rule-error';

/** YYYY-MM-DD（実在する日付）を、その暦の日付のUTC 0時のDateにする */
function toUtcDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || parseValue('date', value, 'ymd_hyphen') === null) {
    throw new ImportRuleError('期間は YYYY-MM-DD 形式の実在する日付で指定してください');
  }
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * 取り込み範囲。取り込みは、この範囲の中のデータを、受け取った内容で置き換える。
 * 範囲の外のデータには触れない。
 */
export class ImportScope {
  private constructor(
    /** 期間の開始日（YYYY-MM-DD。この日を含む） */
    public readonly from: string,
    /** 期間の終了日（YYYY-MM-DD。この日を含む） */
    public readonly to: string,
    public readonly usersMode: ScopeUsersMode,
    public readonly fromDate: Date,
    public readonly toDate: Date
  ) { }

  static create(args: { from: string; to: string; usersMode: ScopeUsersMode }): ImportScope {
    const fromDate = toUtcDate(args.from);
    const toDate = toUtcDate(args.to);
    if (fromDate.getTime() > toDate.getTime()) {
      throw new ImportRuleError('期間の開始日は終了日以前にしてください');
    }
    return new ImportScope(args.from, args.to, args.usersMode, fromDate, toDate);
  }

  /** YYYY-MM-DD の日付が期間に入るか */
  containsDate(date: string): boolean {
    return this.from <= date && date <= this.to;
  }
}

/** 期間を、先頭の月の初日〜最後の月の末日に広げる（月単位のデータの置き換えに使う） */
export function expandToMonths(range: { from: string; to: string }): { from: string; to: string } {
  const [toYear, toMonth] = range.to.split('-').map(Number);
  // 翌月0日 = その月の末日
  const lastDay = new Date(Date.UTC(toYear, toMonth, 0)).getUTCDate();
  return { from: `${range.from.slice(0, 7)}-01`, to: `${range.to.slice(0, 7)}-${String(lastDay).padStart(2, '0')}` };
}

/** YYYY-MM-DD の日付の最小と最大。期間の初期値に使う */
export function dateRangeOf(dates: string[]): { from: string; to: string } | null {
  if (dates.length === 0) return null;
  const sorted = [...dates].sort();
  return { from: sorted[0], to: sorted[sorted.length - 1] };
}
