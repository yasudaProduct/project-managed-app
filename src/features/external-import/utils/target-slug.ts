import type { ImportTarget } from "@/types/external-import";

/** URL に使う対象の名前 */
const SLUG_BY_TARGET: Record<ImportTarget, string> = {
  SCHEDULE: "schedule",
  WORK_RECORD: "work-record",
};

export const IMPORT_SETTINGS_PATH = "/settings/import-sources";

export function mappingEditorPath(sourceId: number, target: ImportTarget): string {
  return `${IMPORT_SETTINGS_PATH}/${sourceId}/${SLUG_BY_TARGET[target]}`;
}

/** 送信元のキーの対応表のページ */
export function keyMappingsPath(sourceId: number): string {
  return `${IMPORT_SETTINGS_PATH}/${sourceId}/keys`;
}

export function targetFromSlug(slug: string): ImportTarget | null {
  const entry = Object.entries(SLUG_BY_TARGET).find(([, value]) => value === slug);
  return entry ? (entry[0] as ImportTarget) : null;
}
