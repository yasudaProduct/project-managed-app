"use client";

import { useQuery } from "@tanstack/react-query";
import { getKeyTargets } from "../actions/key-mapping-actions";
import type { ExternalKeyKind, KeyTargetDto } from "@/types/external-import";

/** キーを対応づける先の候補（利用者キーは当システムの利用者、プロジェクトキーは WBS） */
export function useKeyTargets(kind: ExternalKeyKind, enabled = true) {
  return useQuery({
    queryKey: ["external-import", "key-targets", kind],
    enabled,
    queryFn: async (): Promise<KeyTargetDto[]> => {
      const result = await getKeyTargets(kind);
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
  });
}
