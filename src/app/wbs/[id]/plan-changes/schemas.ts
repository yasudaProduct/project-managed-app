import { z } from 'zod';
import { PLAN_CHANGE_CATEGORIES } from '@/types/plan-change';

const requiredText = (label: string) => z.string().trim().min(1, `${label}を入力してください`);
const id = z.number().int().positive();

/** 日付のみの値（UTC 0時の ISO 8601）。時刻が付いた値は、暦日がずれているおそれがあるため受け付けない */
const utcDate = (label: string) => {
  const message = `${label}を正しく入力してください`;
  return z
    .string()
    .datetime({ message })
    .refine((value) => new Date(value).getTime() % (24 * 60 * 60 * 1000) === 0, message);
};

const HOURS_MESSAGE = '基準工数は0以上の数値で入力してください';

const taskBaselineSchema = z.object({
  startDate: utcDate('基準開始日'),
  endDate: utcDate('基準終了日'),
  manHours: z.number({ message: HOURS_MESSAGE }).min(0, HOURS_MESSAGE).finite(HOURS_MESSAGE),
});

const planChangeItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ADD'),
    name: requiredText('タスク名'),
    phaseId: id,
    assigneeId: id.nullable(),
    baseline: taskBaselineSchema,
  }),
  z.object({ type: z.literal('REMOVE'), taskId: id }),
  z.object({ type: z.literal('BASELINE_CHANGE'), taskId: id, baseline: taskBaselineSchema }),
]);

/** 計画変更の登録の入力。区分ごとの条件（承認が必要、合計が0h など）はドメインで検証する */
export const planChangeSchema = z.object({
  planVersion: z.number().int().min(0),
  category: z.enum(PLAN_CHANGE_CATEGORIES, { message: '区分を選択してください' }),
  approval: z
    .object({ isPaid: z.boolean(), approver: requiredText('承認者'), approvedOn: utcDate('承認日') })
    .nullable(),
  description: requiredText('説明'),
  items: z.array(planChangeItemSchema).min(1, '変更するタスクがありません'),
});
