import { z } from 'zod';
import { BUFFER_PROBABILITY_LEVELS } from '@/types/buffer';

const requiredText = (label: string) => z.string().trim().min(1, `${label}を入力してください`);

const RATIO_MESSAGE = '比率は0より大きく100以下の数値で入力してください';
const IMPACT_MESSAGE = '影響工数は0より大きい数値で入力してください';

/** バッファの明細の入力（フォームと Server Action で共用） */
export const bufferItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('RISK'),
    title: requiredText('内容'),
    riskDescription: requiredText('リスクの記述'),
    impactHours: z.number({ message: IMPACT_MESSAGE }).positive(IMPACT_MESSAGE).finite(IMPACT_MESSAGE),
    impactBreakdown: requiredText('影響工数の内訳'),
    probabilityLevel: z.enum(BUFFER_PROBABILITY_LEVELS, { message: '発生確率を選択してください' }),
    probabilityReason: requiredText('発生確率の根拠'),
    releaseCondition: requiredText('不要になる条件'),
  }),
  z.object({
    type: z.literal('RATIO'),
    title: requiredText('内容'),
    phaseId: z.number().int().positive().nullable(),
    ratioPct: z.number({ message: RATIO_MESSAGE }).positive(RATIO_MESSAGE).max(100, RATIO_MESSAGE),
    ratioReason: requiredText('比率の理由'),
    releaseCondition: z.string().trim().nullable(),
  }),
]);

/** 確定の前に確認した内容 */
export const bufferConfirmationSummarySchema = z.object({
  version: z.number().int().min(0),
  securedHours: z.number(),
  securedAmount: z.number(),
  initialBacHours: z.number(),
  initialBacAmount: z.number(),
  hourlyRate: z.number(),
});
