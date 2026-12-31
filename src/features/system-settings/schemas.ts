import { z } from "zod";

/** フォームは文字列で値を持つため、数値に変換してから検証する（空欄は 0 になり、範囲の検証で弾く） */
const probabilityPctSchema = z.coerce
  .number<number>({ message: "発生確率は整数で入力してください。" })
  .int("発生確率は整数で入力してください。")
  .min(1, "発生確率は1〜100の範囲で入力してください。")
  .max(100, "発生確率は1〜100の範囲で入力してください。");

/** バッファの発生確率の値（フォームと Server Action で共用） */
export const bufferProbabilityPctsSchema = z
  .object({
    HIGH: probabilityPctSchema,
    MEDIUM: probabilityPctSchema,
    LOW: probabilityPctSchema,
  })
  .refine((pcts) => pcts.HIGH > pcts.MEDIUM && pcts.MEDIUM > pcts.LOW, {
    message: "発生確率は、高・中・低の順に小さくなるように入力してください。",
    path: ["MEDIUM"],
  });
