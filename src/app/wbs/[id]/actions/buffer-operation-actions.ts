'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { IBufferOperationApplicationService } from '@/applications/buffer/buffer-operation-application-service';
import type {
  BufferAdditionInput,
  BufferDrawdownCancelInput,
  BufferDrawdownInput,
  BufferOperationsDto,
  BufferReleaseInput,
  BufferRiskReviewInput,
} from '@/applications/buffer/buffer-operation-dto';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import {
  bufferAdditionSchema,
  bufferDrawdownCancelSchema,
  bufferDrawdownSchema,
  bufferReleaseSchema,
  bufferRiskReviewSchema,
} from '../buffer/schemas';

const idSchema = z.number().int().positive();

function getBufferOperationService(): IBufferOperationApplicationService {
  return container.get<IBufferOperationApplicationService>(SYMBOL.IBufferOperationApplicationService);
}

/** 入力とログインを確かめて操作を実行し、成功したら WBS の画面（明細・EVM・タスク）を再検証する */
async function runOperation<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  wbsId: number,
  input: unknown,
  operate: (wbsId: number, userId: string, input: T) => Promise<ActionResult<void>>
): Promise<ActionResult<void>> {
  const parsedWbsId = idSchema.safeParse(wbsId);
  if (!parsedWbsId.success) return { success: false, error: parsedWbsId.error.issues[0].message };
  const parsedInput = schema.safeParse(input);
  if (!parsedInput.success) return { success: false, error: parsedInput.error.issues[0].message };
  const userId = await getCurrentUserId();
  if (!userId) return { success: false, error: 'ログインが必要です' };

  const result = await operate(parsedWbsId.data, userId, parsedInput.data);
  if (result.success) revalidatePath(`/wbs/${wbsId}`, 'layout');
  return result;
}

/** 確定後のバッファの操作に必要な情報（バッファの量・リザーブ分析・入力の選択肢）を取得する。未確定なら null */
export async function getBufferOperations(wbsId: number): Promise<BufferOperationsDto | null> {
  return getBufferOperationService().getOperations(idSchema.parse(wbsId));
}

/** 追加：決裁変更を経て、確保量を増やす */
export async function addBuffer(wbsId: number, input: BufferAdditionInput): Promise<ActionResult<void>> {
  return runOperation(bufferAdditionSchema, wbsId, input, (...args) => getBufferOperationService().addBuffer(...args));
}

/** 取り崩し：バッファから工数を移して、新しいタスクを作る */
export async function drawDownBuffer(wbsId: number, input: BufferDrawdownInput): Promise<ActionResult<void>> {
  return runOperation(bufferDrawdownSchema, wbsId, input, (...args) => getBufferOperationService().drawDown(...args));
}

/** 取り崩しの取り消し：作ったタスクは、削除するか、スコープ変更の記録に付け替えて残す */
export async function cancelBufferDrawdown(
  wbsId: number,
  input: BufferDrawdownCancelInput
): Promise<ActionResult<void>> {
  return runOperation(bufferDrawdownCancelSchema, wbsId, input, (...args) =>
    getBufferOperationService().cancelDrawdown(...args)
  );
}

/** 解放：不要になった分を明細単位で落とす */
export async function releaseBuffer(wbsId: number, input: BufferReleaseInput): Promise<ActionResult<void>> {
  return runOperation(bufferReleaseSchema, wbsId, input, (...args) => getBufferOperationService().release(...args));
}

/** 見直し：リスクの状態と現在の発生確率を更新する */
export async function reviewBufferRisk(wbsId: number, input: BufferRiskReviewInput): Promise<ActionResult<void>> {
  return runOperation(bufferRiskReviewSchema, wbsId, input, (id, _userId, review) =>
    getBufferOperationService().reviewRisk(id, review)
  );
}
