"use server"

import { z } from "zod"
import { container } from "@/lib/inversify.config"
import { IWbsApplicationService } from "@/applications/wbs/wbs-application-service"
import { SYMBOL } from "@/types/symbol"
import { WbsAssignee } from '../components/wbs-assignee-columns'
import type { Assignee } from '@/types/wbs'
import type { ActionResult } from "@/types/action-result"

const wbsApplicationService = container.get<IWbsApplicationService>(SYMBOL.IWbsApplicationService);

export async function getWbsAssignees(wbsId: number): Promise<WbsAssignee[]> {
    const assignees = await wbsApplicationService.getAssignees(wbsId);

    return (assignees ?? [])
        .filter((a) => a.assignee !== null)
        .map((a) => ({
            id: a.assignee!.id,
            assignee: {
                id: a.assignee!.userId,
                name: a.assignee!.name,
                rate: a.assignee!.rate,
                seq: a.assignee!.seq,
            },
            wbsId: a.wbsId,
        }));
}

export async function deleteWbsAssignee(id: number): Promise<ActionResult<void>> {
    const parsed = z.number().int().positive().safeParse(id);
    if (!parsed.success) {
        return { success: false, error: "入力値が不正です。" };
    }

    const result = await wbsApplicationService.deleteAssignee(id);
    if (!result.success) {
        return { success: false, error: result.error ?? "担当者の削除に失敗しました。" };
    }
    return { success: true, data: undefined };
}

const wbsAssigneeInputSchema = z.object({
    assigneeId: z.string().min(1, "担当者を選択してください。"),
    rate: z.number().min(0).max(100),
    costPerHour: z.number().min(0),
    seq: z.number().min(0),
});

export async function createWbsAssignee(wbsId: number, assigneeId: string, rate: number, costPerHour: number, seq: number): Promise<ActionResult<{ id: number }>> {
    const parsed = wbsAssigneeInputSchema.safeParse({ assigneeId, rate, costPerHour, seq });
    if (!parsed.success) {
        return { success: false, error: "入力値が不正です。" };
    }

    const result = await wbsApplicationService.createAssignee({
        wbsId: Number(wbsId),
        assigneeId: parsed.data.assigneeId,
        rate: parsed.data.rate / 100,
        costPerHour: parsed.data.costPerHour,
        seq: parsed.data.seq,
    });
    if (!result.success || result.id === undefined) {
        return { success: false, error: result.error ?? "担当者の追加に失敗しました。" };
    }

    return { success: true, data: { id: result.id } };
}

export async function updateWbsAssignee(id: number, assigneeId: string, rate: number, costPerHour: number, seq: number): Promise<ActionResult<{ id: number }>> {
    const parsed = wbsAssigneeInputSchema.safeParse({ assigneeId, rate, costPerHour, seq });
    if (!parsed.success) {
        return { success: false, error: "入力値が不正です。" };
    }

    const result = await wbsApplicationService.updateAssignee({
        id: Number(id),
        assigneeId: parsed.data.assigneeId,
        rate: parsed.data.rate / 100,
        costPerHour: parsed.data.costPerHour,
        seq: parsed.data.seq,
    });
    if (!result.success || result.id === undefined) {
        return { success: false, error: result.error ?? "担当者の更新に失敗しました。" };
    }

    return { success: true, data: { id: result.id } };
}

export async function getAssignees(wbsId: number): Promise<Assignee[]> {
    const assignees = await wbsApplicationService.getAssignees(Number(wbsId));

    return (assignees ?? [])
        .filter((a): a is { assignee: Assignee; wbsId: number } => a.assignee !== null)
        .map((a) => a.assignee);
}
