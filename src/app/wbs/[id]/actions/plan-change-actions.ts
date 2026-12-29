'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { IPlanChangeApplicationService } from '@/applications/plan-change/plan-change-application-service';
import type { PlanChangeInput, PlanChangeOverviewDto } from '@/applications/plan-change/plan-change-dto';
import { getCurrentUserId } from '@/lib/get-current-user-id';
import { container } from '@/lib/inversify.config';
import type { ActionResult } from '@/types/action-result';
import { SYMBOL } from '@/types/symbol';
import { planChangeSchema } from '@/features/plan-change/schemas';

const idSchema = z.number().int().positive();

function getPlanChangeService(): IPlanChangeApplicationService {
  return container.get<IPlanChangeApplicationService>(SYMBOL.IPlanChangeApplicationService);
}

/** タスクの追加・削除・基準の変更を、計画変更として登録する必要があるか（バッファ計画の確定後か） */
export async function isPlanChangeRequired(wbsId: number): Promise<boolean> {
  return getPlanChangeService().isPlanChangeRequired(idSchema.parse(wbsId));
}

/** 計画変更の画面に必要な情報（今のタスクの基準、登録の選択肢、これまでの記録）を取得する */
export async function getPlanChanges(wbsId: number): Promise<PlanChangeOverviewDto> {
  return getPlanChangeService().getPlanChanges(idSchema.parse(wbsId));
}

/** タスクの追加・削除・基準の変更を、理由と一緒に1件の記録として登録し、記録のIDを返す */
export async function registerPlanChange(
  wbsId: number,
  input: PlanChangeInput
): Promise<ActionResult<{ id: number }>> {
  const parsed = z.object({ wbsId: idSchema, input: planChangeSchema }).safeParse({ wbsId, input });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0].message };
  const userId = await getCurrentUserId();
  if (!userId) return { success: false, error: 'ログインが必要です' };

  const result = await getPlanChangeService().register(parsed.data.wbsId, userId, parsed.data.input);
  if (result.success) revalidatePath(`/wbs/${wbsId}`, 'layout');
  return result;
}
