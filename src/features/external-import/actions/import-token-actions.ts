"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { container } from "@/lib/inversify.config";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import { SYMBOL } from "@/types/symbol";
import type { IImportSourceTokenService } from "@/applications/external-import/import-source-token-service";
import type { ActionResult } from "@/types/action-result";
import { IMPORT_SETTINGS_PATH } from "../utils/target-slug";

const INVALID_INPUT = { success: false, error: "入力値が不正です。" } as const;
// トークンを発行・無効にできるのは、ログインしている人（誰が発行したかを記録するため）
const LOGIN_REQUIRED = { success: false, error: "API トークンを変えるには、ログインしてください。" } as const;

const sourceIdSchema = z.number().int().positive();

function getService(): IImportSourceTokenService {
  return container.get<IImportSourceTokenService>(SYMBOL.IImportSourceTokenService);
}

/** 送信元の API トークンを発行する（あれば置き換える）。トークンは、この戻り値でしか分からない */
export async function issueImportSourceToken(sourceId: number): Promise<ActionResult<{ token: string }>> {
  const parsedId = sourceIdSchema.safeParse(sourceId);
  if (!parsedId.success) return INVALID_INPUT;
  const userId = await getCurrentUserId();
  if (!userId) return LOGIN_REQUIRED;

  const result = await getService().issue(parsedId.data, userId);
  if (result.success) revalidatePath(IMPORT_SETTINGS_PATH);
  return result;
}

/** 送信元の API トークンを無効にする */
export async function revokeImportSourceToken(sourceId: number): Promise<ActionResult<void>> {
  const parsedId = sourceIdSchema.safeParse(sourceId);
  if (!parsedId.success) return INVALID_INPUT;
  if (!(await getCurrentUserId())) return LOGIN_REQUIRED;

  const result = await getService().revoke(parsedId.data);
  if (result.success) revalidatePath(IMPORT_SETTINGS_PATH);
  return result;
}
