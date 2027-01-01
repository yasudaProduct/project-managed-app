"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { container } from "@/lib/inversify.config";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import { SYMBOL } from "@/types/symbol";
import type { IExternalImportApplicationService } from "@/applications/external-import/external-import-application-service";
import type { ActionResult } from "@/types/action-result";
import type {
  ImportExecutionStatusDto,
  ImportPreviewDto,
  ImportSourceOptionDto,
  ImportTarget,
} from "@/types/external-import";
import {
  executeImportSchema,
  importTargetSchema,
  previewImportSchema,
  uploadImportFileSchema,
} from "../schemas";

const INVALID_INPUT = { success: false, error: "入力値が不正です。" } as const;

/** 取り込んだ結果を表示するページ */
const PATHS_BY_TARGET: Record<ImportTarget, string[]> = {
  SCHEDULE: ["/schedule"],
  WORK_RECORD: ["/work-records"],
};

function getService(): IExternalImportApplicationService {
  return container.get<IExternalImportApplicationService>(SYMBOL.IExternalImportApplicationService);
}

/** 取り込むときに選べる送信元 */
export async function getImportSourceOptions(target: ImportTarget): Promise<ImportSourceOptionDto[]> {
  const parsed = importTargetSchema.safeParse(target);
  if (!parsed.success) return [];
  return getService().getSourceOptions(parsed.data);
}

/** ファイルを受け取り、取り込みの計画（プレビュー）を返す。この時点では書き込まない */
export async function uploadImportFile(formData: FormData): Promise<ActionResult<ImportPreviewDto>> {
  const parsed = uploadImportFileSchema.safeParse({
    target: formData.get("target"),
    sourceId: formData.get("sourceId") ?? "",
  });
  const file = formData.get("file");
  if (!parsed.success || !(file instanceof File)) return INVALID_INPUT;

  return getService().upload({
    target: parsed.data.target,
    sourceId: parsed.data.sourceId === "" ? null : Number(parsed.data.sourceId),
    fileName: file.name,
    content: new Uint8Array(await file.arrayBuffer()),
    userId: await getCurrentUserId(),
  });
}

/** 期間を変えて、取り込みの計画を立て直す */
export async function previewImport(
  input: z.infer<typeof previewImportSchema>
): Promise<ActionResult<ImportPreviewDto>> {
  const parsed = previewImportSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  return getService().preview(parsed.data.uploadId, parsed.data.period);
}

/** プレビューで確認した内容を取り込む（ジョブとして実行する） */
export async function executeImport(
  input: z.infer<typeof executeImportSchema>
): Promise<ActionResult<{ jobId: string }>> {
  const parsed = executeImportSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  return getService().requestExecution({
    uploadId: parsed.data.uploadId,
    period: parsed.data.period,
    digest: parsed.data.digest,
    userId: await getCurrentUserId(),
  });
}

/** 取り込まずにやめるとき、受け取ったファイルを消す */
export async function discardImportUpload(uploadId: string): Promise<ActionResult<void>> {
  const parsed = z.string().min(1).safeParse(uploadId);
  if (!parsed.success) return INVALID_INPUT;

  await getService().discard(parsed.data);
  return { success: true, data: undefined };
}

/** 取り込みの実行の状況。終わっていれば、結果を表示するページを更新する */
export async function getImportExecutionStatus(jobId: string): Promise<ActionResult<ImportExecutionStatusDto>> {
  const parsed = z.string().min(1).safeParse(jobId);
  if (!parsed.success) return INVALID_INPUT;

  const status = await getService().getExecutionStatus(parsed.data);
  if (!status) return { success: false, error: "取り込みのジョブが見つかりません。" };

  if (status.status === "COMPLETED" && status.result) {
    for (const path of PATHS_BY_TARGET[status.result.target]) revalidatePath(path);
  }
  return { success: true, data: status };
}
