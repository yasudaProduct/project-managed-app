import { z } from 'zod';
import { PLAN_CHANGE_CATEGORIES } from '@/types/plan-change';
import { requiredId, requiredText, slashDate, utcDate } from '@/utils/field-schemas';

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

/** スコープ変更の承認の情報 */
export const scopeChangeApprovalSchema = z.object({
  isPaid: z.boolean(),
  approver: requiredText('承認者'),
  approvedOn: utcDate('承認日'),
});

/** 計画変更の登録の入力。区分ごとの条件（承認が必要、合計が0h など）はドメインで検証する */
export const planChangeSchema = z.object({
  planVersion: z.number().int().min(0),
  category: z.enum(PLAN_CHANGE_CATEGORIES, { message: '区分を選択してください' }),
  approval: scopeChangeApprovalSchema.nullable(),
  description: requiredText('説明'),
  items: createItemsSchema(utcDate, hours),
});

/** スコープ変更の承認の情報（画面のフォーム） */
export const scopeChangeApprovalFormSchema = z.object({
  isPaid: z
    .enum(['PAID', 'FREE'], { message: '有償か無償かを選択してください' })
    .transform((value) => value === 'PAID'),
  approver: requiredText('承認者'),
  approvedOn: slashDate('承認日'),
});

export const PLAN_CHANGE_CATEGORY_ERROR = { errorMap: () => ({ message: '区分を選択してください' }) };

const description = requiredText('説明');
const scopeChangeReasonFormSchema = z.object({
  category: z.literal('SCOPE_CHANGE'),
  approval: scopeChangeApprovalFormSchema,
  description,
});
const otherReasonFormSchema = z.object({
  category: z.enum(['REPLAN', 'CORRECTION']),
  approval: z.unknown().transform(() => null),
  description,
});

/** 計画変更の理由の入力欄。承認はスコープ変更のときだけ入力し、それ以外では送らない */
export const planChangeReasonFormSchema = z.discriminatedUnion(
  'category',
  [scopeChangeReasonFormSchema, otherReasonFormSchema],
  PLAN_CHANGE_CATEGORY_ERROR
);

/** 計画変更の登録画面のフォーム */
const formItems = { items: createItemsSchema(slashDate, hoursText) };
export const planChangeFormSchema = z.discriminatedUnion(
  'category',
  [scopeChangeReasonFormSchema.extend(formItems), otherReasonFormSchema.extend(formItems)],
  PLAN_CHANGE_CATEGORY_ERROR
);
