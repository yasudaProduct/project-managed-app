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
  /** 省くと、ファイルの日付の範囲を期間にする */
  period: importPeriodSchema.optional(),
});

export const executeImportSchema = z.object({
  uploadId: z.string().min(1),
  period: importPeriodSchema,
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});

/** ファイルと一緒に送る項目（FormData） */
export const uploadImportFileSchema = z.object({
  target: importTargetSchema,
  /** 空文字は「標準形式どおり」 */
  sourceId: z.union([z.literal(""), z.string().regex(/^\d+$/)]),
});

/** 送信元 */
export const importSourceSchema = z.object({
  name: z.string().trim().min(1, "名前を入力してください").max(100, "100文字以内で入力してください"),
  description: z.string().max(500, "500文字以内で入力してください"),
});

export type ImportSourceValues = z.infer<typeof importSourceSchema>;

export const readOptionsSchema = z.object({
  delimiter: z.enum(["comma", "tab"]),
  encoding: z.enum(["utf8", "sjis"]),
  headerRow: z.number().int().min(1).max(1000),
});

const columnMappingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("column"), column: z.string().min(1), format: z.string().max(50).optional() }),
  z.object({ kind: z.literal("constant"), value: z.string().max(200) }),
]);

/** マッピングの内容。項目や書式が標準形式に合っているかは、サーバーのドメインで確かめる */
export const mappingDefinitionSchema = z.object({
  readOptions: readOptionsSchema,
  columns: z.record(z.string().max(50), columnMappingSchema),
  scopeUsers: z.enum(["IN_FILE", "ALL"]),
});

/** 見本の行（先頭の一部だけを送る） */
const sampleTableSchema = z.object({
  columns: z.array(z.string()).max(500),
  rows: z.array(z.array(z.string())).max(50),
  lineNumbers: z.array(z.number().int()).max(50).optional(),
});

export const previewMappingSchema = z.object({
  target: importTargetSchema,
  definition: mappingDefinitionSchema,
  table: sampleTableSchema,
});

export const saveMappingSchema = z.object({
  sourceId: z.number().int().positive(),
  target: importTargetSchema,
  definition: mappingDefinitionSchema,
});

/** 見本のファイルと一緒に送る項目（FormData）。読み方を省くと、ファイルから推定する */
export const readSampleFileSchema = z.object({
  target: importTargetSchema,
  readOptions: z
    .object({
      delimiter: z.enum(["comma", "tab"]),
      encoding: z.enum(["utf8", "sjis"]),
      headerRow: z.coerce.number().int().min(1).max(1000),
    })
    .optional(),
});

/** キーの対応表で扱うキーの種類（USER: 利用者キー → 利用者、PROJECT: プロジェクトキー → WBS） */
export const keyMappingKindSchema = z.enum(["USER", "PROJECT"]);

/** キーの対応（外部のキー → 対応づける先） */
export const keyMappingFormSchema = z.object({
  externalKey: z.string().trim().min(1, "外部のキーを入力してください").max(200, "200文字以内で入力してください"),
  internalId: z.string().min(1, "対応づける先を選んでください"),
});

export type KeyMappingFormValues = z.infer<typeof keyMappingFormSchema>;

export const saveKeyMappingSchema = keyMappingFormSchema.extend({
  sourceId: z.number().int().positive(),
  kind: keyMappingKindSchema,
});
