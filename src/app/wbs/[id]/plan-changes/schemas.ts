import { z } from 'zod';
import { PLAN_CHANGE_CATEGORIES } from '@/types/plan-change';
import { utcDateFromSlashYmd } from '@/utils/date-util';

const requiredText = (label: string) => z.string().trim().min(1, `${label}を入力してください`);
const requiredId = (message?: string) => z.number({ message }).int().positive();
const invalidDate = (label: string) => `${label}を正しく入力してください`;

/** 日付のみの値（UTC 0時の ISO 8601）。時刻が付いた値は、暦日がずれているおそれがあるため受け付けない */
const utcDate = (label: string) =>
  z
    .string()
    .datetime({ message: invalidDate(label) })
    .refine((value) => new Date(value).getTime() % (24 * 60 * 60 * 1000) === 0, invalidDate(label));

/** 画面で入力した日付（YYYY/MM/DD）。UTC 0時の ISO 8601 に変換する */
const slashDate = (label: string) =>
  z.string().transform((value, context) => {
    try {
      return utcDateFromSlashYmd(value).toISOString();
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, message: invalidDate(label) });
      return z.NEVER;
    }
  });

const HOURS_MESSAGE = '基準工数は0以上の数値で入力してください';
const hours = z.number({ message: HOURS_MESSAGE }).min(0, HOURS_MESSAGE).finite(HOURS_MESSAGE);
/** 画面の数値の欄は文字列で値を持つ。空欄を 0 とみなさないように、未入力として扱う */
const hoursText = z.preprocess((value) => (value === '' ? undefined : Number(value)), hours);

/** タスク1件分の変更。日付と工数の受け取り方だけが、フォームと Server Action で違う */
const createItemsSchema = (
  date: typeof utcDate | typeof slashDate,
  manHours: typeof hours | typeof hoursText
) => {
  const baseline = z.object({ startDate: date('基準開始日'), endDate: date('基準終了日'), manHours });
  const taskId = requiredId('タスクを選択してください');
  return z
    .array(
      z.discriminatedUnion('type', [
        z.object({
          type: z.literal('ADD'),
          name: requiredText('タスク名'),
          phaseId: requiredId('工程を選択してください'),
          assigneeId: requiredId().nullable(),
          baseline,
        }),
        z.object({ type: z.literal('REMOVE'), taskId }),
        z.object({ type: z.literal('BASELINE_CHANGE'), taskId, baseline }),
      ])
    )
    .min(1, '変更するタスクがありません');
};

/** 計画変更の登録の入力。区分ごとの条件（承認が必要、合計が0h など）はドメインで検証する */
export const planChangeSchema = z.object({
  planVersion: z.number().int().min(0),
  category: z.enum(PLAN_CHANGE_CATEGORIES, { message: '区分を選択してください' }),
  approval: z
    .object({ isPaid: z.boolean(), approver: requiredText('承認者'), approvedOn: utcDate('承認日') })
    .nullable(),
  description: requiredText('説明'),
  items: createItemsSchema(utcDate, hours),
});

const formFields = { description: requiredText('説明'), items: createItemsSchema(slashDate, hoursText) };

/** 計画変更の登録画面のフォーム。承認はスコープ変更のときだけ入力し、それ以外では送らない */
export const planChangeFormSchema = z.discriminatedUnion(
  'category',
  [
    z.object({
      category: z.literal('SCOPE_CHANGE'),
      approval: z.object({
        isPaid: z
          .enum(['PAID', 'FREE'], { message: '有償か無償かを選択してください' })
          .transform((value) => value === 'PAID'),
        approver: requiredText('承認者'),
        approvedOn: slashDate('承認日'),
      }),
      ...formFields,
    }),
    z.object({
      category: z.enum(['REPLAN', 'CORRECTION']),
      approval: z.unknown().transform(() => null),
      ...formFields,
    }),
  ],
  { errorMap: () => ({ message: '区分を選択してください' }) }
);
