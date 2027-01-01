"use client";

import { useQuery } from "@tanstack/react-query";
import { getKeyTargets } from "../actions/key-mapping-actions";
import type { KeyTargetDto } from "@/types/external-import";

/** 利用者キーを対応づける先の候補（当システムの利用者） */
export function useUserKeyTargets(enabled = true) {
  return useQuery({
    queryKey: ["external-import", "key-targets", "USER"],
    enabled,
    queryFn: async (): Promise<KeyTargetDto[]> => {
      const result = await getKeyTargets("USER");
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
  });
}
