"use server"

import { z } from "zod"
import { revalidatePath } from 'next/cache'
import { container } from "@/lib/inversify.config"
import { SYMBOL } from "@/types/symbol"
import type { IWbsApplicationService } from "@/applications/wbs/wbs-application-service"
import type { Wbs } from '@/types/wbs'
import type { ActionResult } from "@/types/action-result"

function getWbsApplicationService(): IWbsApplicationService {
    return container.get<IWbsApplicationService>(SYMBOL.IWbsApplicationService);
}

export async function getWbsByProjectId(projectId: string): Promise<Wbs[]> {
    return (await getWbsApplicationService().getWbsAll(projectId)) ?? [];
}

export async function getLatestWbsByProjectId(projectId: string): Promise<Wbs | null> {
    return getWbsApplicationService().getLatestWbsByProjectId(projectId);
}

export async function getWbsById(id: number): Promise<Wbs | null> {
    return getWbsApplicationService().getWbsById(Number(id));
}

const wbsInputSchema = z.object({
    name: z.string().min(1, "WBS名は必須です。"),
});

export async function createWbs(projectId: string, wbsData: { name: string }): Promise<ActionResult<{ id: number }>> {
    const parsed = wbsInputSchema.safeParse(wbsData);
    if (!parsed.success) {
        return { success: false, error: "入力値が不正です。" };
    }

    const result = await getWbsApplicationService().createWbs({ name: parsed.data.name, projectId });
    if (!result.success || result.id === undefined) {
        return { success: false, error: result.error ?? "WBSの作成に失敗しました。" };
    }

    revalidatePath(`/projects/${projectId}/wbs`)
    return { success: true, data: { id: result.id } };
}

export async function updateWbs(id: number, wbsData: { name: string }): Promise<ActionResult<{ id: number }>> {
    const parsed = wbsInputSchema.safeParse(wbsData);
    if (!parsed.success) {
        return { success: false, error: "入力値が不正です。" };
    }

    const result = await getWbsApplicationService().updateWbs({ id: Number(id), name: parsed.data.name });
    if (!result.success || result.id === undefined) {
        return { success: false, error: result.error ?? "WBSの更新に失敗しました。" };
    }

    return { success: true, data: { id: result.id } };
}
