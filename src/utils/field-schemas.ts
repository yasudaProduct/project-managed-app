import { z } from 'zod';
import { utcDateFromSlashYmd } from '@/utils/date-util';

/** 複数の機能（バッファ・計画変更・WBS の取り込み）の入力で共用する、項目ごとの検証 */

export const requiredText = (label: string) => z.string().trim().min(1, `${label}を入力してください`);

export const requiredId = (message?: string) => z.number({ message }).int().positive();

/** フォームは文字列で値を持つため、数値に変換してから検証する（空欄は 0 になり、範囲の検証で弾く） */
export const positiveNumber = (message: string) => z.coerce.number<string | number>({ message }).positive(message).finite(message);

const invalidDate = (label: string) => `${label}を正しく入力してください`;

/** 日付のみの値（UTC 0時の ISO 8601）。時刻が付いた値は、暦日がずれているおそれがあるため受け付けない */
export const utcDate = (label: string) =>
  z
    .string()
    .datetime({ message: invalidDate(label) })
    .refine((value) => new Date(value).getTime() % (24 * 60 * 60 * 1000) === 0, invalidDate(label));

/** 画面で入力した日付（YYYY/MM/DD）。UTC 0時の ISO 8601 に変換する */
export const slashDate = (label: string) =>
  z.string().transform((value, context) => {
    try {
      return utcDateFromSlashYmd(value).toISOString();
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, message: invalidDate(label) });
      return z.NEVER;
    }
  });
