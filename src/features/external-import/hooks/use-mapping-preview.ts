"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { previewMapping } from "../actions/import-settings-actions";
import type { ImportTarget, MappingDefinition, MappingPreviewDto, TabularData } from "@/types/external-import";

/** いまの設定を見本の行に当てた結果。設定を変えるたびに取り直す */
export function useMappingPreview(target: ImportTarget, definition: MappingDefinition, table: TabularData | null, sampleId: number) {
  return useQuery({
    queryKey: ["external-import", "mapping-preview", target, sampleId, JSON.stringify(definition)],
    enabled: table !== null,
    queryFn: async (): Promise<MappingPreviewDto> => {
      const result = await previewMapping({ target, definition, table: table as TabularData });
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    placeholderData: keepPreviousData,
    retry: false,
  });
}
