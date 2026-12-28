"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { container } from "@/lib/inversify.config";
import { SYMBOL } from "@/types/symbol";
import { IImportJobApplicationService } from "@/applications/import-job/import-job-application-service";
import { resolveWbsSyncMode } from "@/applications/wbs-sync/wbs-sync-mode";
import type { IUserApplicationService } from "@/applications/user/user-application-service";
import type { IWbsApplicationService } from "@/applications/wbs/wbs-application-service";
import { getCurrentUserId } from "@/lib/get-current-user-id";
import type { ImportJobDto } from "@/types/import-job";
import type { ActionResult } from "@/types/action-result";

function getImportJobService(): IImportJobApplicationService {
  return container.get<IImportJobApplicationService>(
    SYMBOL.IImportJobApplicationService
  );
}

type ImportJobEntity = Awaited<
  ReturnType<IImportJobApplicationService["getAllJobs"]>
>[number];

function formatJob(
  job: ImportJobEntity,
  wbsMap: Map<number, string>,
  userNames: Map<string, string>
): ImportJobDto {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    totalRecords: job.totalRecords,
    processedRecords: job.processedRecords,
    successCount: job.successCount,
    errorCount: job.errorCount,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString(),
    completedAt: job.completedAt?.toISOString(),
    targetMonth: job.targetMonth,
    wbsId: job.wbsId,
    wbsName:
      job.type === "WBS"
        ? job.wbsId
          ? wbsMap.get(job.wbsId) ?? null
          : null
        : job.targetProjectIds && job.targetProjectIds.length > 0
          ? job.targetProjectIds.join(",")
          : null,
    executorName: job.createdBy ? (userNames.get(job.createdBy) ?? null) : null,
    syncMode: job.type === "WBS" ? resolveWbsSyncMode(job.options) : null,
    errorDetails: job.errorDetails,
    result: job.result,
  };
}

export async function getImportJobs(): Promise<ImportJobDto[]> {
  const importJobService = getImportJobService();
  const jobs = await importJobService.getAllJobs();

  const wbsService = container.get<IWbsApplicationService>(
    SYMBOL.IWbsApplicationService
  );
  const wbsIdSet = new Set<number>();
  for (const job of jobs) {
    if (job.type === "WBS" && job.wbsId) {
      wbsIdSet.add(job.wbsId);
    }
  }
  const wbsMap = new Map<number, string>();
  const wbsIdList = Array.from(wbsIdSet);
  if (wbsIdList.length > 0) {
    const results = await Promise.all(
      wbsIdList.map(async (id) => {
        const wbs = await wbsService.getWbsById(id);
        return [id, wbs?.name ?? ""] as const;
      })
    );
    for (const [id, name] of results) {
      wbsMap.set(id, name);
    }
  }

  const userService = container.get<IUserApplicationService>(
    SYMBOL.IUserApplicationService
  );
  const users = await userService.getAllUsers();
  const userNames = new Map(users.map((user) => [user.id, user.name]));

  return jobs.map((job) => formatJob(job, wbsMap, userNames));
}

const createImportJobSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("WBS"),
    wbsId: z.number().int().positive(),
    options: z.object({
      syncMode: z.enum(["diff", "replace"]),
      // プレビューで確認した削除。実行時にこれ以外の削除があれば取り込みを中止する
      confirmedDeletedTaskNos: z.array(z.string()),
    }),
  }),
  z.object({
    type: z.literal("GEPPO"),
    targetProjectIds: z.array(z.string()).optional(),
    targetMonth: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    options: z.record(z.unknown()),
  }),
]);

type CreateImportJobInput = z.infer<typeof createImportJobSchema>;

/** インポートジョブを作成する。実行の記録のため、ログインしていれば実行者を残す */
export async function createImportJob(
  input: CreateImportJobInput
): Promise<ActionResult<{ id: string }>> {
  const parsed = createImportJobSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "入力値が不正です。" };
  }

  const importJobService = getImportJobService();
  const job = await importJobService.createJob({
    ...parsed.data,
    createdBy: (await getCurrentUserId()) ?? undefined,
  });

  revalidatePath("/import-jobs");
  return { success: true, data: { id: job.id } };
}

/**
 * 保留中のジョブを今すぐ実行する。
 * インポートは1件ずつ実行するため、他のジョブが実行中なら実行待ちのまま（isQueued: true）完了後に順番に実行される
 */
export async function executeImportJob(
  id: string
): Promise<ActionResult<{ isQueued: boolean }>> {
  const importJobService = getImportJobService();

  const job = await importJobService.getJob(id);
  if (!job) {
    return { success: false, error: "ジョブが見つかりません" };
  }
  const result = await importJobService.startJob(id);
  if (result === "NOT_PENDING") {
    return { success: false, error: "ジョブは保留中ではありません" };
  }
  if (result === "BUSY") {
    return { success: true, data: { isQueued: true } };
  }

  importJobService.executeJobAsync(id);

  revalidatePath("/import-jobs");
  return { success: true, data: { isQueued: false } };
}

export async function cancelImportJob(
  id: string
): Promise<ActionResult<void>> {
  const importJobService = getImportJobService();
  await importJobService.cancelJob(id);

  revalidatePath("/import-jobs");
  return { success: true, data: undefined };
}
