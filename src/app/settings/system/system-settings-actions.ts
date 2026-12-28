"use server";

import { z } from "zod";
import { container } from "@/lib/inversify.config";
import { SYMBOL } from "@/types/symbol";
import type { ISystemSettingsApplicationService } from "@/applications/system-settings/system-settings-application-service";
import type { ActionResult } from "@/types/action-result";
import type { BufferProbabilityPcts } from "@/types/buffer";

export async function getSystemSettings(): Promise<{
  standardWorkingHours: number;
  defaultUserCostPerHour: number;
  bufferProbabilityPcts: BufferProbabilityPcts;
}> {
  const service = container.get<ISystemSettingsApplicationService>(
    SYMBOL.ISystemSettingsApplicationService
  );
  const settings = await service.getSystemSettings();

  return {
    standardWorkingHours: settings.standardWorkingHours,
    defaultUserCostPerHour: settings.defaultUserCostPerHour || 0,
    bufferProbabilityPcts: settings.bufferProbabilityPcts,
  };
}

const updateSystemSettingsSchema = z.object({
  standardWorkingHours: z
    .number()
    .positive("基本稼働時間は正の数値を入力してください。"),
  defaultUserCostPerHour: z
    .number()
    .min(0, "デフォルト人員原価は0以上の数値を入力してください。")
    .nullable(),
});

export async function updateSystemSettings(
  standardWorkingHours: number,
  defaultUserCostPerHour: number | null
): Promise<ActionResult<void>> {
  const parsed = updateSystemSettingsSchema.safeParse({
    standardWorkingHours,
    defaultUserCostPerHour,
  });
  if (!parsed.success) {
    return { success: false, error: "入力値が不正です。" };
  }

  const service = container.get<ISystemSettingsApplicationService>(
    SYMBOL.ISystemSettingsApplicationService
  );

  await service.updateSystemSettings(
    parsed.data.standardWorkingHours,
    parsed.data.defaultUserCostPerHour
  );

  return { success: true, data: undefined };
}

const probabilityPctSchema = z
  .number()
  .int("発生確率は整数で入力してください。")
  .min(1, "発生確率は1〜100の範囲で入力してください。")
  .max(100, "発生確率は1〜100の範囲で入力してください。");

const updateBufferProbabilityPctsSchema = z
  .object({
    HIGH: probabilityPctSchema,
    MEDIUM: probabilityPctSchema,
    LOW: probabilityPctSchema,
  })
  .refine((pcts) => pcts.HIGH > pcts.MEDIUM && pcts.MEDIUM > pcts.LOW, {
    message: "発生確率は、高・中・低の順に小さくなるように入力してください。",
  });

/** バッファの発生確率の値（高・中・低）を更新する。登録済みの明細の値は変わらない */
export async function updateBufferProbabilityPcts(
  pcts: BufferProbabilityPcts
): Promise<ActionResult<void>> {
  const parsed = updateBufferProbabilityPctsSchema.safeParse(pcts);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0].message };
  }

  await container
    .get<ISystemSettingsApplicationService>(SYMBOL.ISystemSettingsApplicationService)
    .updateBufferProbabilityPcts(parsed.data);

  return { success: true, data: undefined };
}
