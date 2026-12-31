import { z } from 'zod';
import { bufferDrawdownCauseSchema } from '@/features/buffer/schemas';
import {
  PLAN_CHANGE_CATEGORY_ERROR,
  planChangeReasonFormSchema,
  planChangeSchema,
} from '@/features/plan-change/schemas';
import { requiredText } from '@/utils/field-schemas';
import type { WbsImportDecision } from '@/applications/wbs-sync/wbs-import-decision';
import type { ConfirmedImportChangesDto } from '@/types/wbs-import';
import { PLAN_CHANGE_CATEGORY_LABELS } from '@/types/plan-change';
import { formatBufferHours, formatSignedHours } from '@/utils/buffer-format';
import { calculateConfirmedImportTotals, type ImportChoices } from '@/utils/confirmed-import-totals';
import { calendarDateInTimeZone } from '@/utils/date-util';

const addition = { taskNo: z.string().min(1), manHours: z.number().min(0).finite() };
const drawdown = { cause: bufferDrawdownCauseSchema, reason: requiredText('理由') };

/**
 * バッファ計画の確定後のインポートについて、プレビューで決めた内容。
 * 計画の状態によるルール（未使用の枠、組み替えは合計0h など）は、実行するときにドメインで検証する
 */
const wbsImportDecisionSchema: z.ZodType<WbsImportDecision> = z.object({
  planVersion: z.number().int().min(0),
  additions: z.array(
    z.discriminatedUnion('handling', [
      z.object({ ...addition, handling: z.literal('PLAN_CHANGE') }),
      z.object({ ...addition, handling: z.literal('DRAWDOWN'), ...drawdown }),
      z.object({ ...addition, handling: z.literal('SKIP') }),
    ])
  ),
  planChange: planChangeSchema.pick({ category: true, approval: true, description: true }).nullable(),
  acceptsShortage: z.boolean(),
});

/** インポートジョブの作成の入力 */
export const createImportJobSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('WBS'),
    wbsId: z.number().int().positive(),
    options: z
      .object({
        syncMode: z.enum(['diff', 'replace']),
        // プレビューで確認した削除。実行時にこれ以外の削除があれば取り込みを中止する
        confirmedDeletedTaskNos: z.array(z.string()),
        decision: wbsImportDecisionSchema.optional(),
      })
      // 確定後は、洗い替えを受け付けない
      .refine(({ syncMode, decision }) => syncMode === 'diff' || decision === undefined),
  }),
  z.object({
    type: z.literal('GEPPO'),
    targetProjectIds: z.array(z.string()).optional(),
    targetMonth: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    options: z.record(z.string(), z.unknown()),
  }),
]);

const choicesSchema = z.object({
  additions: z.array(
    z.discriminatedUnion('handling', [
      z.object({ handling: z.enum(['PLAN_CHANGE', 'SKIP']) }),
      z.object({ handling: z.literal('DRAWDOWN'), ...drawdown }),
    ])
  ),
  deletedTaskNos: z.array(z.string()),
  acceptsShortage: z.boolean(),
});

/** 計画変更の理由。計画変更として追加・削除するタスクがなければ入力を求めず、NONE とする */
const reasonSchema = z.preprocess(
  (values) => {
    const { additions, deletedTaskNos } = values as ImportChoices;
    const needsReason = deletedTaskNos.length > 0 || additions.some(({ handling }) => handling === 'PLAN_CHANGE');
    return needsReason ? values : { category: 'NONE' };
  },
  z.discriminatedUnion(
    'category',
    [z.object({ category: z.literal('NONE') }), ...planChangeReasonFormSchema.options],
    PLAN_CHANGE_CATEGORY_ERROR
  )
);

/**
 * 確定後のインポートのプレビューのフォーム。
 * 取り込みは後から（ジョブとして）実行するので、実行したときに失敗しないように、画面に示している値で確かめられるルールはここでも検証する
 */
export const createConfirmedImportFormSchema = (changes: ConfirmedImportChangesDto) =>
  z.intersection(choicesSchema, reasonSchema).superRefine((values, context) => {
    const addIssue = (path: string[], message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const { planChangeHours, drawnHours } = calculateConfirmedImportTotals(changes, values);
    const { additions, acceptsShortage } = values;

    if (values.category === 'REPLAN' && planChangeHours !== null && planChangeHours !== 0) {
      addIssue(
        ['category'],
        `${PLAN_CHANGE_CATEGORY_LABELS.REPLAN}は、工数の増減の合計が0hのときだけ登録できます（現在 ${formatSignedHours(planChangeHours)}）`
      );
    }
    if (values.category === 'CORRECTION' && additions.some(({ handling }) => handling === 'PLAN_CHANGE')) {
      addIssue(['category'], `${PLAN_CHANGE_CATEGORY_LABELS.CORRECTION}では、タスクを追加できません`);
    }
    if (values.category === 'SCOPE_CHANGE' && new Date(values.approval.approvedOn) > calendarDateInTimeZone(new Date())) {
      addIssue(['approval', 'approvedOn'], '承認日は、登録日以前の日付にしてください');
    }
    if (drawnHours > changes.buffer.unusedHours) {
      addIssue(['acceptsShortage'], `未使用の枠（${formatBufferHours(changes.buffer.unusedHours)}）を超えています`);
    } else if (drawnHours > changes.buffer.remainingHours && !acceptsShortage) {
      addIssue(['acceptsShortage'], 'バッファ残を超えることを確認してください');
    }
  });
