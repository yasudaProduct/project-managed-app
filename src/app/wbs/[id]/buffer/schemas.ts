import { z } from 'zod';
import { BUFFER_PROBABILITY_LEVELS, BUFFER_RISK_STATUSES } from '@/types/buffer';
import { scopeChangeApprovalSchema } from '../plan-changes/schemas';
import { positiveNumber, requiredId, requiredText, utcDate } from '../schemas';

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

/** 追加。確保量との関係など、台帳や明細の状態によるルールはドメインで検証する（以下の操作も同じ） */
export const bufferAdditionSchema = z.object({
  planVersion,
  item: z.discriminatedUnion('type', [riskBufferItemSchema, ratioBufferItemSchema, scopeChangeRatioItemSchema]),
  reason: requiredText('追加の理由'),
  approver: requiredText('承認者'),
  approvedOn: utcDate('承認日'),
});

/** 取り崩し */
export const bufferDrawdownSchema = z.object({
  planVersion,
  hours: positiveNumber(HOURS_MESSAGE),
  cause: z.discriminatedUnion(
    'type',
    [
      z.object({ type: z.literal('RISK_OCCURRENCE'), itemId: requiredId('発生したリスクを選択してください') }),
      z.object({ type: z.literal('OMISSION') }),
    ],
    { errorMap: () => ({ message: '理由の区分を選択してください' }) }
  ),
  reason: requiredText('理由'),
  task: z.object({
    name: requiredText('タスク名'),
    phaseId: requiredId('工程を選択してください'),
    assigneeId: requiredId().nullable(),
    startDate: utcDate('予定開始日'),
    endDate: utcDate('予定終了日'),
  }),
  acceptsShortage: z.boolean(),
});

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
    { errorMap: () => ({ message: '作ったタスクの扱いを選択してください' }) }
  ),
});

/** 解放 */
export const bufferReleaseSchema = z.object({
  planVersion,
  itemId: requiredId(ITEM_MESSAGE),
  hours: positiveNumber(HOURS_MESSAGE),
  reason: requiredText('解放の理由'),
});

/** 見直し */
export const bufferRiskReviewSchema = z.object({
  planVersion,
  itemId: requiredId(ITEM_MESSAGE),
  status: z.enum(BUFFER_RISK_STATUSES, { message: '状態を選択してください' }),
  probabilityLevel,
});
