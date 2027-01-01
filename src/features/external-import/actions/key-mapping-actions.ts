"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { container } from "@/lib/inversify.config";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import { SYMBOL } from "@/types/symbol";
import type { IKeyMappingApplicationService } from "@/applications/external-import/key-mapping-application-service";
import type { ActionResult } from "@/types/action-result";
import type { ExternalKeyMappingDto, KeyTargetDto } from "@/types/external-import";
import { keyMappingKindSchema, saveKeyMappingSchema } from "../schemas";
import { keyMappingsPath } from "../utils/target-slug";

const INVALID_INPUT = { success: false, error: "入力値が不正です。" } as const;
// 設定を変えられるのは、ログインしている人（誰が変えたかを記録するため）
const LOGIN_REQUIRED = { success: false, error: "設定を変えるには、ログインしてください。" } as const;

const idSchema = z.number().int().positive();

function getService(): IKeyMappingApplicationService {
  return container.get<IKeyMappingApplicationService>(SYMBOL.IKeyMappingApplicationService);
}

/** 送信元のキーの対応表。送信元がなければ null */
export async function getKeyMappings(
  sourceId: number
): Promise<{ source: { id: number; name: string }; mappings: ExternalKeyMappingDto[] } | null> {
  const parsedId = idSchema.safeParse(sourceId);
  if (!parsedId.success) return null;

  const service = getService();
  const source = await service.findSource(parsedId.data);
  if (!source) return null;
  return { source, mappings: await service.list(source.id) };
}

/** 対応づける先の候補 */
export async function getKeyTargets(kind: z.infer<typeof keyMappingKindSchema>): Promise<ActionResult<KeyTargetDto[]>> {
  const parsed = keyMappingKindSchema.safeParse(kind);
  if (!parsed.success) return INVALID_INPUT;

  return { success: true, data: await getService().listTargets(parsed.data) };
}

/** 外部のキーを、社内のデータに対応づける（同じキーの対応があれば上書き） */
export async function saveKeyMapping(input: z.infer<typeof saveKeyMappingSchema>): Promise<ActionResult<void>> {
  const parsed = saveKeyMappingSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;
  const userId = await getCurrentUserId();
  if (!userId) return LOGIN_REQUIRED;

  const result = await getService().save({ ...parsed.data, userId });
  if (result.success) revalidatePath(keyMappingsPath(parsed.data.sourceId));
  return result;
}

export async function deleteKeyMapping(sourceId: number, id: number): Promise<ActionResult<void>> {
  const parsedSourceId = idSchema.safeParse(sourceId);
  const parsedId = idSchema.safeParse(id);
  if (!parsedSourceId.success || !parsedId.success) return INVALID_INPUT;
  if (!(await getCurrentUserId())) return LOGIN_REQUIRED;

  const result = await getService().delete(parsedSourceId.data, parsedId.data);
  if (result.success) revalidatePath(keyMappingsPath(parsedSourceId.data));
  return result;
}
