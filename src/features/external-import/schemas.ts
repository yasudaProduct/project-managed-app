import { z } from "zod";

export const importTargetSchema = z.enum(["SCHEDULE", "WORK_RECORD"]);

const calendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付を入力してください");

/** 取り込み範囲の期間 */
export const importPeriodSchema = z
  .object({ from: calendarDateSchema, to: calendarDateSchema })
  .refine(({ from, to }) => from <= to, { message: "開始日は終了日以前にしてください", path: ["to"] });

export type ImportPeriodValues = z.infer<typeof importPeriodSchema>;

export const previewImportSchema = z.object({
  uploadId: z.string().min(1),
  period: importPeriodSchema,
});

export const executeImportSchema = previewImportSchema.extend({
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});

/** ファイルと一緒に送る項目（FormData） */
export const uploadImportFileSchema = z.object({
  target: importTargetSchema,
  /** 空文字は「標準形式どおり」 */
  sourceId: z.union([z.literal(""), z.string().regex(/^\d+$/)]),
});
