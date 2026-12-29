import { z } from 'zod';
import { BUFFER_PROBABILITY_LEVELS, BUFFER_RISK_STATUSES } from '@/types/buffer';
import { scopeChangeApprovalFormSchema, scopeChangeApprovalSchema } from '@/features/plan-change/schemas';
import { positiveNumber, requiredId, requiredText, slashDate, utcDate } from '@/utils/field-schemas';

const RATIO_MESSAGE = '比率は0より大きく100以下の数値で入力してください';
const IMPACT_MESSAGE = '影響工数は0より大きい数値で入力してください';
const HOURS_MESSAGE = '工数は0より大きい数値で入力してください';
const ITEM_MESSAGE = '対象の明細を選択してください';

const probabilityLevel = z.enum(BUFFER_PROBABILITY_LEVELS, { message: '発生確率を選択してください' });
const ratioPct = positiveNumber(RATIO_MESSAGE).pipe(z.number().max(100, RATIO_MESSAGE));
/** 画面を開いたときの計画の版 */
const planVersion = z.number().int().min(0);

/** リスクの明細の入力（フォームと Server Action で共用） */
export const riskBufferItemSchema = z.object({
  type: z.literal('RISK'),
  title: requiredText('内容'),
  riskDescription: requiredText('リスクの記述'),
  impactHours: positiveNumber(IMPACT_MESSAGE),
  impactBreakdown: requiredText('影響工数の内訳'),
  probabilityLevel,
  probabilityReason: requiredText('発生確率の根拠'),
  releaseCondition: requiredText('不要になる条件'),
});

/** 比率の明細の入力（フォームと Server Action で共用） */
export const ratioBufferItemSchema = z.object({
  type: z.literal('RATIO'),
  title: requiredText('内容'),
  phaseId: z.number().int().positive().nullable(),
  ratioPct,
  ratioReason: requiredText('比率の理由'),
  releaseCondition: z.string().trim().nullable(),
});

export const bufferItemSchema = z.discriminatedUnion('type', [riskBufferItemSchema, ratioBufferItemSchema]);

export const cancelReasonSchema = z.object({ reason: requiredText('取り消しの理由') });

/** 確定の前に確認した内容 */
export const bufferConfirmationSummarySchema = z.object({
  version: z.number().int().min(0),
  securedHours: z.number(),
  securedAmount: z.number(),
  initialBacHours: z.number(),
  initialBacAmount: z.number(),
  hourlyRate: z.number(),
});

/** スコープ変更で増えた範囲を対象にした、比率の明細の入力 */
const scopeChangeRatioItemSchema = ratioBufferItemSchema.omit({ phaseId: true }).extend({
  type: z.literal('SCOPE_CHANGE_RATIO'),
  scopeChangeId: requiredId('対象のスコープ変更を選択してください'),
});

/** 追加の理由と承認。日付の受け取り方だけが、フォームと Server Action で違う（以下も同じ） */
const createAdditionApproval = (date: typeof utcDate | typeof slashDate) => ({
  reason: requiredText('追加の理由'),
  approver: requiredText('承認者'),
  approvedOn: date('承認日'),
});

/** 追加。確保量との関係など、台帳や明細の状態によるルールはドメインで検証する（以下の操作も同じ） */
export const bufferAdditionSchema = z.object({
  planVersion,
  item: z.discriminatedUnion('type', [riskBufferItemSchema, ratioBufferItemSchema, scopeChangeRatioItemSchema]),
  ...createAdditionApproval(utcDate),
});

/** 追加の画面のフォーム。明細の項目と承認を1階層で持つ */
const additionFormFields = createAdditionApproval(slashDate);
export const bufferAdditionFormSchema = z.discriminatedUnion('type', [
  riskBufferItemSchema.extend(additionFormFields),
  ratioBufferItemSchema.extend(additionFormFields),
  scopeChangeRatioItemSchema.extend(additionFormFields),
]);

/** 取り崩しの理由の区分。リスクの発生なら、発生したリスクの明細も選ぶ */
export const bufferDrawdownCauseSchema = z.discriminatedUnion(
  'type',
  [
    z.object({ type: z.literal('RISK_OCCURRENCE'), itemId: requiredId('発生したリスクを選択してください') }),
    z.object({ type: z.literal('OMISSION') }),
  ],
  { errorMap: () => ({ message: '理由の区分を選択してください' }) }
);

const createDrawdownSchema = (date: typeof utcDate | typeof slashDate) =>
  z.object({
    hours: positiveNumber(HOURS_MESSAGE),
    cause: bufferDrawdownCauseSchema,
    reason: requiredText('理由'),
    task: z.object({
      name: requiredText('タスク名'),
      phaseId: requiredId('工程を選択してください'),
      assigneeId: requiredId().nullable(),
      startDate: date('予定開始日'),
      endDate: date('予定終了日'),
    }),
    acceptsShortage: z.boolean(),
  });

/** 取り崩し */
export const bufferDrawdownSchema = createDrawdownSchema(utcDate).extend({ planVersion });

/** 取り崩しの画面のフォーム。画面に示している上限も確かめる（登録するときに、サーバー側で計算し直して判定する） */
export const createBufferDrawdownFormSchema = (limits: { unusedHours: number; remainingHours: number }) =>
  createDrawdownSchema(slashDate).superRefine(({ hours, acceptsShortage }, context) => {
    if (hours > limits.unusedHours) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['hours'],
        message: `未使用の枠（${limits.unusedHours}h）を超えるため、取り崩せません。先に「追加」で確保量を増やしてください`,
      });
    } else if (hours > limits.remainingHours && !acceptsShortage) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['acceptsShortage'],
        message: 'バッファ残を超えることを確認してください',
      });
    }
  });

const HANDLING_ERROR = { errorMap: () => ({ message: '作ったタスクの扱いを選択してください' }) };

/** 取り崩しの取り消し */
export const bufferDrawdownCancelSchema = cancelReasonSchema.extend({
  planVersion,
  drawdownEntryId: requiredId('取り消す取り崩しを選択してください'),
  task: z.discriminatedUnion(
    'handling',
    [
      z.object({ handling: z.literal('DELETE') }),
      z.object({ handling: z.literal('RECLASSIFY'), approval: scopeChangeApprovalSchema }),
    ],
    HANDLING_ERROR
  ),
});

/** 取り崩しの取り消しの画面のフォーム。承認は、タスクを残すときだけ入力する */
export const bufferDrawdownCancelFormSchema = z.discriminatedUnion(
  'handling',
  [
    cancelReasonSchema.extend({ handling: z.literal('DELETE') }),
    cancelReasonSchema.extend({ handling: z.literal('RECLASSIFY'), approval: scopeChangeApprovalFormSchema }),
  ],
  HANDLING_ERROR
);

/** 解放 */
export const bufferReleaseSchema = z.object({
  planVersion,
  itemId: requiredId(ITEM_MESSAGE),
  hours: positiveNumber(HOURS_MESSAGE),
  reason: requiredText('解放の理由'),
});

/** 解放の画面のフォーム。画面に示している上限も確かめる */
export const createBufferReleaseFormSchema = (releasableHours: number) =>
  bufferReleaseSchema.pick({ reason: true }).extend({
    hours: positiveNumber(HOURS_MESSAGE).pipe(
      z.number().max(releasableHours, `この明細で解放できるのは、${releasableHours}h までです`)
    ),
  });

/** 見直し */
export const bufferRiskReviewSchema = z.object({
  planVersion,
  itemId: requiredId(ITEM_MESSAGE),
  status: z.enum(BUFFER_RISK_STATUSES, { message: '状態を選択してください' }),
  probabilityLevel,
});

/** 見直しの画面のフォーム */
export const bufferRiskReviewFormSchema = bufferRiskReviewSchema.pick({ status: true, probabilityLevel: true });
