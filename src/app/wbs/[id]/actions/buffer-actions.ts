'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { IBufferPlanApplicationService } from '@/applications/buffer/buffer-plan-application-service';
import type {
  BufferConfirmationPreview,
  BufferConfirmationSummary,
  BufferItemInput,
  BufferPlanDto,
} from '@/applications/buffer/buffer-plan-dto';
import { isBufferConfirmationEnabled } from '@/lib/feature-flags';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import { bufferConfirmationSummarySchema, bufferItemSchema } from '../buffer/schemas';

const idSchema = z.number().int().positive();
const CONFIRMATION_DISABLED = { success: false, error: 'バッファ計画の確定は、まだ利用できません' } as const;
const LOGIN_REQUIRED = { success: false, error: 'ログインが必要です' } as const;

function getBufferPlanService(): IBufferPlanApplicationService {
  return container.get<IBufferPlanApplicationService>(SYMBOL.IBufferPlanApplicationService);
}

function invalidInput(error: z.ZodError): { success: false; error: string } {
  return { success: false, error: error.issues[0].message };
}

/** 成功したときだけ、WBS の画面（明細・EVM）を再検証する */
function revalidateOnSuccess(wbsId: number, result: ActionResult<void>): ActionResult<void> {
  if (result.success) revalidatePath(`/wbs/${wbsId}`, 'layout');
  return result;
}

/** バッファ計画（明細・確定時の値・台帳）を取得する */
export async function getBufferPlan(wbsId: number): Promise<BufferPlanDto> {
  return getBufferPlanService().getBufferPlan(idSchema.parse(wbsId));
}

export async function addBufferItem(wbsId: number, input: BufferItemInput): Promise<ActionResult<void>> {
  const parsed = z.object({ wbsId: idSchema, input: bufferItemSchema }).safeParse({ wbsId, input });
  if (!parsed.success) return invalidInput(parsed.error);

  return revalidateOnSuccess(wbsId, await getBufferPlanService().addItem(parsed.data.wbsId, parsed.data.input));
}

export async function updateBufferItem(
  wbsId: number,
  itemId: number,
  input: BufferItemInput
): Promise<ActionResult<void>> {
  const parsed = z
    .object({ wbsId: idSchema, itemId: idSchema, input: bufferItemSchema })
    .safeParse({ wbsId, itemId, input });
  if (!parsed.success) return invalidInput(parsed.error);

  return revalidateOnSuccess(
    wbsId,
    await getBufferPlanService().updateItem(parsed.data.wbsId, parsed.data.itemId, parsed.data.input)
  );
}

export async function deleteBufferItem(wbsId: number, itemId: number): Promise<ActionResult<void>> {
  const parsed = z.object({ wbsId: idSchema, itemId: idSchema }).safeParse({ wbsId, itemId });
  if (!parsed.success) return invalidInput(parsed.error);

  return revalidateOnSuccess(wbsId, await getBufferPlanService().deleteItem(parsed.data.wbsId, parsed.data.itemId));
}

/** 確定すると固定される値と、基準を補うタスクの一覧を取得する（何も書き込まない） */
export async function previewBufferConfirmation(wbsId: number): Promise<ActionResult<BufferConfirmationPreview>> {
  if (!isBufferConfirmationEnabled()) return CONFIRMATION_DISABLED;
  const parsed = idSchema.safeParse(wbsId);
  if (!parsed.success) return invalidInput(parsed.error);

  return getBufferPlanService().previewConfirmation(parsed.data);
}

/** バッファ計画を確定する。reviewed は previewBufferConfirmation で確認した内容 */
export async function confirmBufferPlan(
  wbsId: number,
  reviewed: BufferConfirmationSummary
): Promise<ActionResult<void>> {
  if (!isBufferConfirmationEnabled()) return CONFIRMATION_DISABLED;
  const parsed = z.object({ wbsId: idSchema, reviewed: bufferConfirmationSummarySchema }).safeParse({ wbsId, reviewed });
  if (!parsed.success) return invalidInput(parsed.error);
  const userId = await getCurrentUserId();
  if (!userId) return LOGIN_REQUIRED;

  return revalidateOnSuccess(
    wbsId,
    await getBufferPlanService().confirm(parsed.data.wbsId, userId, parsed.data.reviewed)
  );
}

export async function cancelBufferConfirmation(wbsId: number, reason: string): Promise<ActionResult<void>> {
  if (!isBufferConfirmationEnabled()) return CONFIRMATION_DISABLED;
  const parsed = z
    .object({ wbsId: idSchema, reason: z.string().trim().min(1, '取り消しの理由を入力してください') })
    .safeParse({ wbsId, reason });
  if (!parsed.success) return invalidInput(parsed.error);
  const userId = await getCurrentUserId();
  if (!userId) return LOGIN_REQUIRED;

  return revalidateOnSuccess(
    wbsId,
    await getBufferPlanService().cancelConfirmation(parsed.data.wbsId, userId, parsed.data.reason)
  );
}
