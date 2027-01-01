"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { container } from "@/lib/inversify.config";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import { SYMBOL } from "@/types/symbol";
import type { IImportSettingsApplicationService } from "@/applications/external-import/import-settings-application-service";
import type { ActionResult } from "@/types/action-result";
import type {
  ImportSourceListItemDto,
  ImportTarget,
  MappingEditorDto,
  MappingPreviewDto,
  SampleFileDto,
} from "@/types/external-import";
import {
  importSourceSchema,
  importTargetSchema,
  previewMappingSchema,
  readSampleFileSchema,
  saveMappingSchema,
  type ImportSourceValues,
} from "../schemas";
import { IMPORT_SETTINGS_PATH } from "../utils/target-slug";

const INVALID_INPUT = { success: false, error: "入力値が不正です。" } as const;
// 設定を変えられるのは、ログインしている人（誰が変えたかを記録するため）
const LOGIN_REQUIRED = { success: false, error: "設定を変えるには、ログインしてください。" } as const;

const sourceIdSchema = z.number().int().positive();

function getService(): IImportSettingsApplicationService {
  return container.get<IImportSettingsApplicationService>(SYMBOL.IImportSettingsApplicationService);
}

/** 設定を変えたあと、送信元を表示しているページを更新する */
function revalidateImportPages(): void {
  revalidatePath(IMPORT_SETTINGS_PATH);
  revalidatePath("/schedule/import");
}

export async function getImportSources(): Promise<ImportSourceListItemDto[]> {
  return getService().listSources();
}

export async function createImportSource(input: ImportSourceValues): Promise<ActionResult<{ id: number }>> {
  const parsed = importSourceSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;
  if (!(await getCurrentUserId())) return LOGIN_REQUIRED;

  const result = await getService().createSource(parsed.data);
  if (result.success) revalidateImportPages();
  return result;
}

export async function updateImportSource(id: number, input: ImportSourceValues): Promise<ActionResult<void>> {
  const parsedId = sourceIdSchema.safeParse(id);
  const parsed = importSourceSchema.safeParse(input);
  if (!parsedId.success || !parsed.success) return INVALID_INPUT;
  if (!(await getCurrentUserId())) return LOGIN_REQUIRED;

  const result = await getService().updateSource(parsedId.data, parsed.data);
  if (result.success) revalidateImportPages();
  return result;
}

export async function deleteImportSource(id: number): Promise<ActionResult<void>> {
  const parsedId = sourceIdSchema.safeParse(id);
  if (!parsedId.success) return INVALID_INPUT;
  if (!(await getCurrentUserId())) return LOGIN_REQUIRED;

  const result = await getService().deleteSource(parsedId.data);
  if (result.success) revalidateImportPages();
  return result;
}

/** マッピングの設定画面に出す内容。送信元がなければ null */
export async function getMappingEditor(sourceId: number, target: ImportTarget): Promise<MappingEditorDto | null> {
  const parsedId = sourceIdSchema.safeParse(sourceId);
  const parsedTarget = importTargetSchema.safeParse(target);
  if (!parsedId.success || !parsedTarget.success) return null;
  return getService().getMappingEditor(parsedId.data, parsedTarget.data);
}

/** 見本のファイルを読む（保存しない）。先頭の行と、つなぎの候補を返す */
export async function readSampleFile(formData: FormData): Promise<ActionResult<SampleFileDto>> {
  const delimiter = formData.get("delimiter");
  const parsed = readSampleFileSchema.safeParse({
    target: formData.get("target"),
    readOptions:
      delimiter === null
        ? undefined
        : { delimiter, encoding: formData.get("encoding"), headerRow: formData.get("headerRow") },
  });
  const file = formData.get("file");
  if (!parsed.success || !(file instanceof File)) return INVALID_INPUT;

  return getService().readSample({
    target: parsed.data.target,
    content: new Uint8Array(await file.arrayBuffer()),
    readOptions: parsed.data.readOptions,
  });
}

/** 設定の途中のマッピングを見本の行に当てた結果 */
export async function previewMapping(input: z.infer<typeof previewMappingSchema>): Promise<ActionResult<MappingPreviewDto>> {
  const parsed = previewMappingSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  return getService().previewMapping(parsed.data);
}

export async function saveMappingProfile(input: z.infer<typeof saveMappingSchema>): Promise<ActionResult<void>> {
  const parsed = saveMappingSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;
  const userId = await getCurrentUserId();
  if (!userId) return LOGIN_REQUIRED;

  const result = await getService().saveMapping({ ...parsed.data, userId });
  if (result.success) revalidateImportPages();
  return result;
}
