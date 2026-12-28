import { z } from 'zod';
import { BUFFER_PROBABILITY_LEVELS } from '@/types/buffer';

const requiredText = (label: string) => z.string().trim().min(1, `${label}を入力してください`);

/** フォームは文字列で値を持つため、数値に変換してから検証する（空欄は 0 になり、範囲の検証で弾く） */
const positiveNumber = (message: string) => z.coerce.number({ message }).positive(message).finite(message);

const RATIO_MESSAGE = '比率は0より大きく100以下の数値で入力してください';
const IMPACT_MESSAGE = '影響工数は0より大きい数値で入力してください';

/** リスクの明細の入力（フォームと Server Action で共用） */
export const riskBufferItemSchema = z.object({
  type: z.literal('RISK'),
  title: requiredText('内容'),
  riskDescription: requiredText('リスクの記述'),
  impactHours: positiveNumber(IMPACT_MESSAGE),
  impactBreakdown: requiredText('影響工数の内訳'),
  probabilityLevel: z.enum(BUFFER_PROBABILITY_LEVELS, { message: '発生確率を選択してください' }),
  probabilityReason: requiredText('発生確率の根拠'),
  releaseCondition: requiredText('不要になる条件'),
});

/** 比率の明細の入力（フォームと Server Action で共用） */
export const ratioBufferItemSchema = z.object({
  type: z.literal('RATIO'),
  title: requiredText('内容'),
  phaseId: z.number().int().positive().nullable(),
  ratioPct: positiveNumber(RATIO_MESSAGE).pipe(z.number().max(100, RATIO_MESSAGE)),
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
